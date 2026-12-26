# Hybrid A*: case study

- **Project:** project-5 · [/projects/hybrid-a-star/](https://kshitijsharma2204.github.io/portfolio/projects/hybrid-a-star/) · source: https://github.com/kshitijSharma2204/hybrid_astar
- **Status:** `approved` (on the site)
- **Code:** [hybrid_astar/tree/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa](https://github.com/kshitijSharma2204/hybrid_astar/tree/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa)
- **To publish:** check everything below against the code, sort out the notes, then set `"status": "approved"` for this entry in `src/data/case-studies.json`.
- **Preview:** `npm run preview:drafts`, then open the project page at http://127.0.0.1:4323/portfolio/

## Notes before publishing

- [ ] I ran the 43 C++ tests and planned S1 to S4 again (2026-12-25): same expansions and path lengths as docs/RESULTS.md.
- [ ] Next steps are my suggestions based on the limitations in the repo; the repo has no roadmap.

## Problem

Plan smooth, collision-free paths for a car-like vehicle on an occupancy grid. Plain grid A* gives paths a car can't follow, because a car can't turn on the spot.

## Approach

The planner searches over (x, y, heading) with short arcs the car can drive, forwards and in reverse, and checks the car's full 4.5 × 2.0 m footprint along each one. Now and then it tries a Reeds-Shepp curve straight to the goal, and stops when one is collision-free. The result is shortened and smoothed. The core is a C++ library with a command-line tool, and pybind11 bindings let Python plan, plot and animate the search. I wrote everything except the Reeds-Shepp curves, which come from OMPL.

### Data flow

1. **Distance maps**: One map of the distance to the goal around obstacles (Dijkstra), and one of the distance to the nearest obstacle for collision checks. (`src/planner.cpp, src/collision.cpp`)
2. **Search**: 0.5 m arcs at 5 steering angles, forward and reverse, for a 2.5 m wheelbase and 5.17 m turning radius. Reversing and changing direction cost extra. (`src/planner.cpp`)
3. **Connect to the goal**: Try a Reeds-Shepp curve every 10 expansions, and on every expansion within 10 m of the goal. (`src/planner.cpp, src/reeds_shepp.cpp`)
4. **Shortcut**: Replace zig-zags between direction changes with shorter collision-free Reeds-Shepp curves. (`src/shortcut.cpp`)
5. **Smooth**: Gradient descent on each stretch between direction changes. If the result collides or turns too tightly, the unsmoothed stretch is kept. (`src/smoother.cpp`)
6. **Python**: Plan from numpy arrays, plot the path and animate the recorded search. (`python/`)

## Design decisions

### Dropping ROS

The first version was a ROS 2 package because I wanted to write the planner in C++ and draw in Python. But the planner ran once and published one path, so nothing was live. pybind11 does the same job with a direct function call, and the project now builds with plain CMake. The old version is still there under the tag v1-ros2.

Code: [Python bindings](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/python/bindings.cpp) · [v1 and why ROS is gone](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/README.md#v1-and-why-ros-is-gone)

### Two heuristics, take the larger

The distance map knows about obstacles but not the turning radius. The Reeds-Shepp length knows the turning radius but not the obstacles. I use whichever is larger. With the distance map alone, parallel parking fails, because next to the slot the distance is close to zero whatever the heading.

Code: [computeHeuristic](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/src/planner.cpp#L315-L324) · [With and without it](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#reeds-shepp-heuristic)

### Fast collision checks that stay exact

Four circles covering the car are checked against a distance map first, which takes about 60 ns. They're too cautious near the bumpers, so when they report a hit, an exact check goes over every grid cell under the car. Over 100,000 random poses this gave the same answers as the exact check alone, in 422 ns instead of 1,132 ns on average. I also tried a k-d tree, but the distance map was about 15 times faster.

Code: [Circle and exact checks](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/src/collision.cpp#L89-L167) · [Benchmark](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#collision-checking)

### Finding out why paths were too long

At one point the new planner's path on the demo map was 104 m, longer than the old one's. Steering costs were charged per step, and I had halved the step length, so turning had become almost twice as expensive as driving straight. I had also raised the heuristic weight to 5 to make the search finish. Setting the steering costs to 0 and the weight to 2, using 0.5 m cells and adding the shortcut pass brought it down to 87 m. The search on that map takes longer now, 561 ms instead of 306 ms.

Code: [Each change on its own](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#why-the-s1-path-used-to-be-104-m) · [Shortcut pass](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/src/shortcut.cpp#L23-L103)

## Evaluation

| Metric | Value | Unit | How it was measured | Source |
|---|---|---|---|---|
| Random maps solved | 50 | of 50 | 50 random 40 × 40 m maps with 14 boxes and 6 discs each, start and goal at least 20 m apart, planned once each with the default settings. Search time only, on one core of an i7-10870H, Release build. | [hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#benchmark-default-parameters](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#benchmark-default-parameters) |
| Random maps, median search time | 29.8 | ms | 50 random 40 × 40 m maps with 14 boxes and 6 discs each, start and goal at least 20 m apart, planned once each with the default settings. Search time only, on one core of an i7-10870H, Release build. | [hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#benchmark-default-parameters](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#benchmark-default-parameters) |
| Random maps, 95th percentile search time | 62.7 | ms | 50 random 40 × 40 m maps with 14 boxes and 6 discs each, start and goal at least 20 m apart, planned once each with the default settings. Search time only, on one core of an i7-10870H, Release build. | [hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#benchmark-default-parameters](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#benchmark-default-parameters) |
| Parallel parking, median search time | 205.9 | ms | 30 × 14 m map with a slot 1.5 m longer than the car, planned 20 times. Same machine and settings. | [hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#benchmark-default-parameters](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#benchmark-default-parameters) |
| Random maps solved by the old version | 39 | of 50 | Same 50 maps. v1 is the old planner with only ROS removed, limited to 30 s per map. | [hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#v1-vs-v2](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#v1-vs-v2) |
| Demo map path length, new version | 87 | m | Final path length on the 80 × 80 m demo map, for the same start and goal. | [hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#v1-vs-v2](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#v1-vs-v2) |
| Demo map path length, old version | 94 | m | Final path length on the 80 × 80 m demo map, for the same start and goal. | [hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#v1-vs-v2](https://github.com/kshitijSharma2204/hybrid_astar/blob/9e6d638ddc9fdab6c41c2d8ab9cae76d93dc8efa/docs/RESULTS.md#v1-vs-v2) |

## Limitations

- It can miss a path that exists. With a parking slot only 1 m longer than the car it finds nothing, even though the car fits. Parallel parking also fails at some heuristic weights and cell sizes.
- Paths can pass very close to obstacles, down to 5 cm on the random maps.
- It minimises cost, not length, so the path it picks isn't always the shortest one.
- Static maps only, one thread, and no speed or steering-rate limits.

## Next steps

- Search from the goal back to the start for tight parking slots
- Add a cost for driving close to obstacles

## How to reproduce

On Ubuntu 24.04, install the packages listed in the README, run tools/setup_venv.sh and build with CMake. tools/demo.py S2 makes the parking animation and tools/benchmark.py runs the benchmark. docs/RESULTS.md has the exact commit and command for each table.

---

_Generated from `src/data/case-studies.json` with `npm run case-studies:review`._
