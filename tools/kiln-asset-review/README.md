# CyberWorld Warrior asset review in Kiln

The optional builder uses the official MIT [Kiln Python library](https://docs.kiln.app/developers/python-library-quickstart/) to create a native local project, tasks and run records. Keep its virtual environment outside the project if preferred; no provider, shell installer, service endpoint, AI judge, telemetry client or API key is configured here.

In a Python 3.12 virtual environment:
```sh
python -m pip install -r tools/kiln-asset-review/requirements.txt
python tools/kiln-asset-review/build_project.py /path/to/new/local/review
```

Open the generated `project.kiln` in Kiln. The prompt task has a provider-independent character brief; the review task stores two reject examples drawn from actual Three.js captures. These records are reviews, not automated image eval scores. Pin the asset revision and add front/profile/¾, chase-camera, in-engine motion and rights evidence to future reviews. Keep private source images and unreleased assets out of the public repository.

Kiln is useful for repeatable briefs, prompt comparisons and evidence-based acceptance. It does not generate geometry, rig a GLB, retarget clips, or certify the look. Use the existing Tripo/Blender workflow for those stages and the offline Three.js reviewer to capture proof. No model release is implied by a green software check.
