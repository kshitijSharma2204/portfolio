# 3D Scene Reconstruction: case study

- **Project:** project-2 · [/projects/3d-scene-reconstruction/](https://kshitijsharma2204.github.io/portfolio/projects/3d-scene-reconstruction/) · source: https://github.com/kshitijSharma2204/NERF-Project
- **Status:** `approved` (on the site)
- **Code:** [NERF-Project/tree/550811fc3eb69d689c1605c00ff161d474c4ecc0](https://github.com/kshitijSharma2204/NERF-Project/tree/550811fc3eb69d689c1605c00ff161d474c4ecc0) · [SfM-CV/tree/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c](https://github.com/kshitijSharma2204/SfM-CV/tree/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c)
- **To publish:** check everything below against the code, sort out the notes, then set `"status": "approved"` for this entry in `src/data/case-studies.json`.
- **Preview:** `npm run preview:drafts`, then open the project page at http://127.0.0.1:4323/portfolio/

## Notes before publishing

- [ ] I ran the SfM tests (11 passed) and the pipeline again and got the same metrics.json. Seed 7 gives 0.36 px and 1,768 points.

## Problem

Two related problems. NeRF: given photos of an object taken from known camera positions, render it from viewpoints that were never photographed. Structure from motion (SfM): given ordinary photos, work out where the cameras were and build a sparse 3D point cloud.

## Approach

The first part is my PyTorch implementation of NeRF (Mildenhall et al., 2020), trained on the Blender LEGO scene at 400×400. Each 3D point and viewing direction is positionally encoded and passed to two MLPs, a coarse one and a fine one (8 layers, 256 units, skip connection at layer 4). A pixel's colour comes from volume rendering along its camera ray: 64 stratified samples for the coarse network, then 128 more placed where the coarse network found density. I first trained it on a cloud A100 and later lost that model. The version here has the fixes described below and was retrained from scratch for 200,000 steps on my laptop's 6 GB RTX 3060, entirely in fp32. The second part is an incremental SfM pipeline in Python, run on five 800×600 photos of a building. RANSAC, the 8-point algorithm, triangulation and the bundle adjustment cost and Jacobian are written with NumPy. OpenCV provides SIFT and the PnP RANSAC solver, and SciPy provides the least-squares optimizer.

### Data flow

1. **Load data**: Training images are loaded as RGBA and composited onto white, the same background the renderer assumes. They stay on the GPU. (`scripts/data_loader.py`)
2. **Sample rays**: 1,024 random pixels per step. For the first 500 steps they only come from the central 50% of each image. (`scripts/train.py`)
3. **Coarse pass**: 64 stratified samples per ray. Samples in cells the occupancy grid marks as empty skip the MLP. (`scripts/render_rays.py, scripts/occupancy.py`)
4. **Fine pass**: 128 extra samples drawn from the coarse weights, merged with the coarse ones and run through the fine MLP. (`scripts/render_rays.py`)
5. **Optimize**: MSE on both the coarse and fine colours. Adam at 5e-4, decaying by 10× over 500,000 steps. (`scripts/train.py`)
6. **Evaluate**: Deterministic renders of all 200 test views, scored with PSNR and SSIM. (`scripts/evaluate.py, scripts/metrics.py`)
7. **SfM: match and verify**: SIFT matches between every pair of images, checked with a fundamental matrix from RANSAC, then linked into tracks across images. (`src/feature_extraction.py, src/estimation_utils.py, src/tracks.py`)
8. **SfM: add cameras**: Start from the best pair, then add the image that sees the most known points with PnP and triangulate new ones. (`src/reconstruction.py, src/pnp_estimation.py`)
9. **SfM: refine**: Bundle adjustment over all cameras and points after each new image, then bad points are removed. (`src/bundle_adjustment.py`)

## Design decisions

### Hierarchical sampling

The coarse network's weights along each ray act as a probability distribution, and the 128 fine samples are drawn from it, so the fine network spends its effort near surfaces. The fine sample positions are detached, as in the paper. My first version didn't do this, which let gradients from the fine network leak into the coarse one.

Code: [sample_pdf](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/scripts/render_rays.py#L27-L50) · [Fine samples drawn from detached weights](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/scripts/render_rays.py#L118-L120)

### Skipping empty space with an occupancy grid

I wrote a 128³ occupancy grid over the cube [-1.5, 1.5]³. Every 16 steps it queries the coarse network's density and keeps a decaying maximum of each cell's opacity. Samples that land in empty cells skip both MLPs. In a 5,000-step test with everything else the same, the grid cut the time per step from 223 ms to 93 ms and ended at the same validation PSNR (23.19 dB with and without it), skipping about two thirds of all samples.

Code: [OccupancyGrid](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/scripts/occupancy.py#L15-L90) · [Grid on/off comparison](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/README.md#occupancy-grid-ablation)

### Keeping early training from collapsing

Short fp32 runs sometimes collapsed into a plain white image: the fine MLP's raw density went negative everywhere, so its ReLU passed no gradient and it never recovered. Two tricks from the paper and nerf-pytorch fixed it. One is a 500-step warm-up that samples only the middle of each image. The other is Gaussian noise (std 1.0) added to the raw density during training. With only the warm-up, one of three seeds still collapsed. With both, all three trained normally.

Code: [Centre-crop sampling](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/scripts/train.py#L43-L58) · [precrop_iters, raw_noise_std](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/configs/synthetic_lego.yaml)

### A fair background and repeatable scores

The first version's loader threw away the alpha channel, so it trained on black backgrounds while the renderer composited onto white. Now the ground truth is composited onto white as well. For evaluation, rendering has no jitter and the fine samples are placed deterministically, so scoring the same checkpoint twice gives exactly the same numbers.

Code: [RGBA load and white compositing](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/scripts/data_loader.py#L8-L27) · [Deterministic evaluation](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/scripts/evaluate.py)

### Training that survives interruptions

A 7.5-hour run on a laptop needs to survive interruptions. Each checkpoint stores both models, the Adam state, the learning-rate schedule, the step, every RNG state, the config, the git commit and the occupancy grid. Checkpoints are written atomically, the newest three are kept, and --resume continues exactly where training stopped.

Code: [NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/scripts/checkpoint.py](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/scripts/checkpoint.py)

### SfM: one camera convention everywhere

My first version mixed up the camera's centre with its translation in the PnP refinement and in bundle adjustment, so refining the poses made them worse. Now a camera is always a rotation and a centre, and all projection code goes through one small module. The tests use a synthetic scene with known cameras that turn as they move, so the same mistake would show up as a large error.

Code: [Projection and the camera convention](https://github.com/kshitijSharma2204/SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/src/geometry.py) · [Synthetic scene and projection test](https://github.com/kshitijSharma2204/SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/tests/test_sfm.py#L31-L46)

### SfM: RANSAC in pixels

A match counts as an inlier when its Sampson distance is under 1.5 px. My earlier test used the raw epipolar constraint, which has no fixed unit and threw away most of the good matches. The matrix is then estimated again from all of its inliers.

Code: [Sampson distance and RANSAC](https://github.com/kshitijSharma2204/SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/src/estimation_utils.py#L38-L90)

### SfM: robust bundle adjustment

A soft-L1 loss limits how far a few wrong matches can pull the result, and the first camera stays fixed so the whole scene can't drift. I worked out the sparse Jacobian by hand, and a test checks it against finite differences.

Code: [Bundle adjustment and Jacobian](https://github.com/kshitijSharma2204/SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/src/bundle_adjustment.py#L8-L68) · [Jacobian and outlier tests](https://github.com/kshitijSharma2204/SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/tests/test_sfm.py#L102-L128)

## Evaluation

| Metric | Value | Unit | How it was measured | Source |
|---|---|---|---|---|
| Mean PSNR | 31.2 | dB | All 200 test views of the Blender LEGO scene at 400×400. Each view is rendered deterministically, saved as an 8-bit PNG and scored against the ground truth composited onto white. PSNR is −10·log10(MSE) on RGB values in [0, 1]. SSIM uses an 11×11 Gaussian window with σ = 1.5, averaged over the RGB channels. The standard deviation across views is 1.35 dB for PSNR and 0.0051 for SSIM. I never used the test views for any decision during development; only three validation views were used for that. | [NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/docs/RESULTS.md](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/docs/RESULTS.md) · [NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/outputs/v2/eval/metrics.json](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/outputs/v2/eval/metrics.json) |
| Mean SSIM | 0.9615 | unitless (0 to 1) | All 200 test views of the Blender LEGO scene at 400×400. Each view is rendered deterministically, saved as an 8-bit PNG and scored against the ground truth composited onto white. PSNR is −10·log10(MSE) on RGB values in [0, 1]. SSIM uses an 11×11 Gaussian window with σ = 1.5, averaged over the RGB channels. The standard deviation across views is 1.35 dB for PSNR and 0.0051 for SSIM. I never used the test views for any decision during development; only three validation views were used for that. | [NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/docs/RESULTS.md](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/docs/RESULTS.md) · [NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/outputs/v2/eval/metrics.json](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/outputs/v2/eval/metrics.json) |
| Worst single view (PSNR) | 27.73 | dB | All 200 test views of the Blender LEGO scene at 400×400. Each view is rendered deterministically, saved as an 8-bit PNG and scored against the ground truth composited onto white. PSNR is −10·log10(MSE) on RGB values in [0, 1]. SSIM uses an 11×11 Gaussian window with σ = 1.5, averaged over the RGB channels. The standard deviation across views is 1.35 dB for PSNR and 0.0051 for SSIM. I never used the test views for any decision during development; only three validation views were used for that. | [NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/outputs/v2/eval/metrics.json](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/outputs/v2/eval/metrics.json) |
| Best single view (PSNR) | 33.4 | dB | All 200 test views of the Blender LEGO scene at 400×400. Each view is rendered deterministically, saved as an 8-bit PNG and scored against the ground truth composited onto white. PSNR is −10·log10(MSE) on RGB values in [0, 1]. SSIM uses an 11×11 Gaussian window with σ = 1.5, averaged over the RGB channels. The standard deviation across views is 1.35 dB for PSNR and 0.0051 for SSIM. I never used the test views for any decision during development; only three validation views were used for that. | [NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/outputs/v2/eval/metrics.json](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/outputs/v2/eval/metrics.json) |
| Training time for 200,000 steps | 7.48 | hours | One uninterrupted run of ./run_lego.sh training.max_steps=200000 at commit 5df01d3, on an RTX 3060 Laptop GPU (6 GB) in fp32 with TF32 off. The time includes 40 validation passes and the checkpoint saves. | [NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/docs/RESULTS.md](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/docs/RESULTS.md) |
| Peak GPU memory while training | 2.97 | GiB | One uninterrupted run of ./run_lego.sh training.max_steps=200000 at commit 5df01d3, on an RTX 3060 Laptop GPU (6 GB) in fp32 with TF32 off. The time includes 40 validation passes and the checkpoint saves. | [NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/docs/RESULTS.md](https://github.com/kshitijSharma2204/NERF-Project/blob/550811fc3eb69d689c1605c00ff161d474c4ecc0/docs/RESULTS.md) |
| SfM: mean reprojection error | 0.37 | px | Five 800×600 photos of a building, SIFT matches, RANSAC seed 0. The error is the mean over all 5,012 observations in the final model, which leaves out any above 3 px. There is no ground truth for these photos, so this measures how well the model fits the images, not how accurate the poses are. Running on a separate set of supplied matches gives the same 0.37 px, and camera poses within about 0.2° in rotation and 1.5% of the camera path in position. | [SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/README.md#results](https://github.com/kshitijSharma2204/SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/README.md#results) · [SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/outputs/metrics.json](https://github.com/kshitijSharma2204/SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/outputs/metrics.json) |
| SfM: 3D points | 1761 | points | Five 800×600 photos of a building, SIFT matches, RANSAC seed 0. The error is the mean over all 5,012 observations in the final model, which leaves out any above 3 px. There is no ground truth for these photos, so this measures how well the model fits the images, not how accurate the poses are. Running on a separate set of supplied matches gives the same 0.37 px, and camera poses within about 0.2° in rotation and 1.5% of the camera path in position. | [SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/README.md#results](https://github.com/kshitijSharma2204/SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/README.md#results) · [SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/outputs/metrics.json](https://github.com/kshitijSharma2204/SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/outputs/metrics.json) |
| SfM: cameras placed, out of 5 | 5 | cameras | Five 800×600 photos of a building, SIFT matches, RANSAC seed 0. The error is the mean over all 5,012 observations in the final model, which leaves out any above 3 px. There is no ground truth for these photos, so this measures how well the model fits the images, not how accurate the poses are. Running on a separate set of supplied matches gives the same 0.37 px, and camera poses within about 0.2° in rotation and 1.5% of the camera path in position. | [SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/README.md#results](https://github.com/kshitijSharma2204/SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/README.md#results) · [SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/outputs/metrics.json](https://github.com/kshitijSharma2204/SfM-CV/blob/ea4de5a2934b395dfc1dfb60d5e152bf9c8fa73c/outputs/metrics.json) |

## Limitations

- NeRF has only been trained on one synthetic, object-centred scene with known camera poses. I haven't tried it on real photos yet.
- Trained and scored at 400×400, half the resolution used in the NeRF paper, so these numbers can't be compared directly with published results.
- Validation PSNR was still slowly rising at 200,000 steps (31.46 dB at the last check), so the model hasn't fully converged.
- Rendering is slow: about 6 seconds per 400×400 image on the laptop GPU.
- The first model's 29.90 dB isn't comparable with these numbers. That model is lost, so it could only be scored on four saved views against a black background.
- SfM has only been run on one set of five photos. It gives a sparse point cloud with no real-world scale, and it expects images with lens distortion already removed.

## Next steps

- Train for longer, since validation PSNR hadn't levelled off
- Compare against Instant-NGP and 3D Gaussian Splatting on the same split, metrics and GPU

## How to reproduce

Put the Blender LEGO data in data/synthetic/lego/ and run ./run_lego.sh training.max_steps=200000. It trains, scores all 200 test views into outputs/v2/eval/metrics.json and renders the fly-around video. On a 6 GB laptop GPU it takes about 7.5 hours. docs/RESULTS.md in the repository has the unrounded numbers and the full scoring method. For SfM, run python main.py in the SfM-CV repo. It takes a few seconds and writes the point cloud, figures and metrics.json to outputs/.

---

_Generated from `src/data/case-studies.json` with `npm run case-studies:review`._
