# LiDAR Odometry & SLAM Stack: case study

- **Project:** project-1 · [/projects/lidar-odometry-slam-stack/](https://kshitijsharma2204.github.io/portfolio/projects/lidar-odometry-slam-stack/) · source: https://github.com/kshitijSharma2204/cpp_slam_stack
- **Status:** `approved` (on the site)
- **Code:** [cpp_slam_stack/tree/b1f4eab428793d8ca0fc7f7e6a762a8e76031241](https://github.com/kshitijSharma2204/cpp_slam_stack/tree/b1f4eab428793d8ca0fc7f7e6a762a8e76031241)
- **To publish:** check everything below against the code, sort out the notes, then set `"status": "approved"` for this entry in `src/data/case-studies.json`.
- **Preview:** `npm run preview:drafts`, then open the project page at http://127.0.0.1:4323/portfolio/

## Notes before publishing

- [ ] I recomputed ATE, KITTI drift and per-scan translation error from the saved trajectories with a separate script and got the same numbers as the README (2026-12-25).
- [ ] Per-scan rotation error uses the README value (0.0980°). The plot in the repo says 0.0964° because its script uses a different angle formula.
- [ ] Mean revisit error is taken from the README. The repo has no script that computes it, so I haven't recomputed it.

## Problem

Work out a car's trajectory and a map from KITTI Velodyne scans alone, with the code structured like a live sensor system: scans replayed at the timing they were captured, bounded memory between stages, and the result checked against ground truth.

## Approach

A producer thread releases the scans of a KITTI raw drive into a fixed-size queue at their original spacing. A consumer thread filters each scan and registers it against a running voxel map with KISS-ICP-style scan-to-map ICP. When the drive is over, a back end finds places the car came back to, verifies them with ICP, and optimizes a pose graph so the trajectory and map agree with themselves. There's no ROS, and no GPS or IMU in the estimate.

### Data flow

1. **KITTI replay**: DataLoader reads the scans; ReplayClock and ReplayScheduler release them at their original capture times. (`src/kitti/, src/replay/`)
2. **Bounded queue**: Fixed-size, thread-safe queue. The producer blocks when the consumer falls behind. (`src/pipeline/BoundedQueue.hpp`)
3. **Preprocess**: Drop invalid returns, range filter, voxel downsample. (`src/preprocessor/`)
4. **Scan-to-map ICP**: Constant-velocity initial guess, adaptive correspondence threshold, robust Gauss-Newton against a voxel hash map. (`src/odometry/`)
5. **Keyframes**: Keep a pose and a thinned scan every 3 m or 15 degrees for the back end. (`src/mapping/KeyframeStore.hpp`)
6. **Find loops**: Scan Context proposes earlier places that look alike, then ICP against a small submap confirms or rejects each one. (`src/loop_closure/`)
7. **Pose graph**: Optimize all keyframe poses, down-weighting loops that disagree with the rest, then carry the correction over to every scan. (`src/pose_graph/`)
8. **Evaluate and view**: Absolute trajectory error, KITTI drift and per-scan error against ground truth, plus Open3D playback. (`src/evaluation/, apps/`)

## Design decisions

### Back-pressure instead of buffering

The stages are joined by a fixed-size queue. When odometry falls behind, the reader blocks instead of piling scans up in memory, so scans waiting to be processed can't grow without limit on a long drive.

Code: [Thread-safe bounded queue; push blocks while full](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/src/pipeline/BoundedQueue.hpp)

### Two checks before trusting a loop

A false loop bends the whole map, so a match has to pass twice. Scan Context compares the scans' height patterns and gives a rough heading. Then ICP aligns the scan to a submap in three passes, tightening the match distance from 4 m to 1 m. I only score points above the road, because flat ground lines up anywhere: at least 70% of them must land within 0.5 m of the map, with an RMSE of at most 0.3 m.

Code: [Candidates from Scan Context](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/src/loop_closure/LoopDetector.cpp#L47-L86) · [ICP check and acceptance](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/src/loop_closure/LoopDetector.cpp#L88-L138) · [Thresholds](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/src/loop_closure/LoopDetector.hpp#L23-L31)

### A pose graph that can reject bad loops

I wrote the optimizer myself: sparse Levenberg-Marquardt over SE(3) poses, using Eigen's sparse solver. A normal robust loss has a problem here. Before optimization, a correct loop disagrees with the drifted odometry about as much as a wrong one, so it gets thrown out too. I used graduated non-convexity instead: every loop starts trusted and the loss is tightened in steps, so only the loops that still disagree at the end lose their weight.

Code: [Levenberg-Marquardt solver](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/src/pose_graph/PoseGraph.cpp#L82-L168) · [Graduated non-convexity](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/src/pose_graph/PoseGraph.cpp#L180-L230) · [Pose graph tests](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/tests/pose_graph/unit_test_pose_graph.cpp)

### Robust Gauss-Newton on a thread pool

Nearest-neighbour search and building the normal equations are split across a fixed pool of workers that is reused every iteration. Each thread keeps its own partial sums, so the math itself needs no locks. Odometry and the loop check share the same ICP code.

Code: [ThreadPool, correspondences, solver and ICP loop](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/src/odometry/Registration.cpp#L22-L205)

### Leaving deskew off

I wrote a deskew step that uses the car's velocity to undo motion distortion, but turning it on made drift worse on these drives. KITTI's _sync scans are understood to be motion-compensated already, and my version guessed each point's time from its index while KITTI stores points ring by ring. The code is still there, off by default.

Code: [enable_deskew is false](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/src/pipeline/PipelineTypes.hpp#L81) · [Step 5 explains why](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#pipeline-walkthrough)

### Strict build and tests

C++20 with -Wall -Wextra -Wpedantic -Werror and 21 unit and integration test files (GoogleTest and CTest). CI builds and tests the debug, AddressSanitizer and UndefinedBehaviorSanitizer presets. It skips the Open3D viewer to keep build times down.

Code: [Warnings as errors, C++20](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/CMakeLists.txt) · [CI presets](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/.github/workflows/ci.yml)

## Evaluation

| Metric | Value | Unit | How it was measured | Source |
|---|---|---|---|---|
| Trajectory error (ATE), seq 00, odometry | 5.19 | m | Position RMSE after the best rigid alignment to the KITTI odometry ground truth, which is first converted to the Velodyne frame. Sequence 00: 4,541 poses. Sequence 05: 2,761 poses. The HDL-64E vertical angle correction (0.205°) is on, as in KISS-ICP. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure) |
| Trajectory error (ATE), seq 00, loop-closed | 1.36 | m | Position RMSE after the best rigid alignment to the KITTI odometry ground truth, which is first converted to the Velodyne frame. Sequence 00: 4,541 poses. Sequence 05: 2,761 poses. The HDL-64E vertical angle correction (0.205°) is on, as in KISS-ICP. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure) |
| Trajectory error (ATE), seq 05, odometry | 2.74 | m | Position RMSE after the best rigid alignment to the KITTI odometry ground truth, which is first converted to the Velodyne frame. Sequence 00: 4,541 poses. Sequence 05: 2,761 poses. The HDL-64E vertical angle correction (0.205°) is on, as in KISS-ICP. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure) |
| Trajectory error (ATE), seq 05, loop-closed | 0.79 | m | Position RMSE after the best rigid alignment to the KITTI odometry ground truth, which is first converted to the Velodyne frame. Sequence 00: 4,541 poses. Sequence 05: 2,761 poses. The HDL-64E vertical angle correction (0.205°) is on, as in KISS-ICP. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure) |
| Mean revisit error, seq 00, odometry | 7.97 | m | Difference between the estimated and true relative pose at places the car visited twice, averaged. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure) |
| Mean revisit error, seq 00, loop-closed | 0.78 | m | Difference between the estimated and true relative pose at places the car visited twice, averaged. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure) |
| Mean revisit error, seq 05, odometry | 4.51 | m | Difference between the estimated and true relative pose at places the car visited twice, averaged. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure) |
| Mean revisit error, seq 05, loop-closed | 0.23 | m | Difference between the estimated and true relative pose at places the car visited twice, averaged. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure) |
| Translation drift, seq 00, loop-closed | 0.693 | % | KITTI segment drift: relative error over 100 to 800 m segments divided by their length, sampled as in the KITTI devkit. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure) |
| Translation drift, seq 05, loop-closed | 0.562 | % | KITTI segment drift: relative error over 100 to 800 m segments divided by their length, sampled as in the KITTI devkit. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure) |
| Rotation drift, seq 00, loop-closed | 0.343 | deg/100 m | KITTI segment drift in rotation, over the same 100 to 800 m segments as translation drift. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure) |
| Rotation drift, seq 05, loop-closed | 0.279 | deg/100 m | KITTI segment drift in rotation, over the same 100 to 800 m segments as translation drift. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#loop-closure) |
| Mean translation error per scan, seq 00 | 0.0301 | m | Relative pose error between consecutive scans, for odometry only. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#sequence-00](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#sequence-00) |
| Mean rotation error per scan, seq 00 | 0.098 | deg | Relative pose error between consecutive scans, for odometry only. The error plot works out the angle with a different formula and shows 0.0964. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#sequence-00](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#sequence-00) |
| Mean translation error per scan, seq 05 | 0.0223 | m | Relative pose error between consecutive scans, for odometry only. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#sequence-05](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#sequence-05) |
| Mean rotation error per scan, seq 05 | 0.0646 | deg | Relative pose error between consecutive scans, for odometry only. | [cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#sequence-05](https://github.com/kshitijSharma2204/cpp_slam_stack/blob/b1f4eab428793d8ca0fc7f7e6a762a8e76031241/README.md#sequence-05) |

## Limitations

- Loop closure only fixes drift where the car comes back to a place it has seen. On a drive that never does, the error keeps growing.
- The back end runs once after the drive, so the live pose isn't corrected while driving.
- Nothing absolute, such as GPS or a prior map, ties the result down.
- Tested on two KITTI sequences. I set the loop thresholds on 05 and ran 00 with them unchanged, but another sensor or city may need different ones.

## Next steps

- Run loop closure on its own thread during the drive
- IMU fusion with an error-state Kalman filter
- Absolute correction from GPS/RTK or a prior map
- A script that runs and scores every sequence, to catch regressions

## How to reproduce

Build with the CMake presets (clang, C++20, Ninja), point src/config/dataset_config.json at a local copy of the KITTI raw data, then run run_odometry with --slam-out, --gt and --calib to print the metrics for both trajectories. The README has the full commands.

---

_Generated from `src/data/case-studies.json` with `npm run case-studies:review`._
