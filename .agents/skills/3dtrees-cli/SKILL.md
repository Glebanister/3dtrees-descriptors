---
name: 3dtrees-cli
description: Upload point-cloud Datasets to 3Dtrees.earth, or find and download Datasets and their products (terrain, surface and canopy height models, the merged point cloud, tree models and metrics), with the `3dtrees` CLI on a User's behalf. Turn a folder of LAS/LAZ files into an upload manifest together with the User, check it, upload it, resume it after an interruption and report each Dataset's status; search the STAC catalogue and download chosen files within the daily limit. Use for "upload these point clouds", "contribute this folder", bulk or scripted uploads, checking a CLI upload, "find datasets in this area", "download the rasters" or STAC questions. Not for production inspection of other people's uploads (use 3dtrees-dataset-status).
---

# 3Dtrees CLI for agents

The skill ships with the CLI, so it always matches the installed version. Read
it before using the CLI:

```bash
3dtrees skill
```

If `3dtrees` is missing, install it first:
`uv tool install git+https://github.com/3dTrees-earth/3dtrees-cli`.
For production inspection of other people's uploads, use
`3dtrees-dataset-status` instead.
