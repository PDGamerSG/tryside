# Building the 3D human and garment patterns

The files in `public/models` and `public/garments` are generated. You only need this to change them.

1. Install Blender 5.2 and the [MPFB](https://extensions.blender.org/add-ons/mpfb/) extension 2.0.18.
2. Download the CC0 packs `makehuman_system_assets`, `shirts01` and `pants01` from `https://files.makehumancommunity.org/asset_packs/<name>/<name>_cc0.zip` and unzip each into a folder of the same name.
3. Run, for `f` and `m`:

```bash
PACKS=/path/to/packs blender -b -P tools/blender/build_body.py -- f public
PACKS=/path/to/packs blender -b -P tools/blender/build_garments.py -- f public
```

`build_body.py` writes the rendered human with its measurement morphs and five moves, plus a light collision mesh with tape-measure lines. `build_garments.py` cuts single-layer patterns whose edges know how much of their length runs around the body.

## Licences

These scripts import MPFB, so they are GPL-3.0-or-later. The meshes, skins, hair and base clothes come from CC0 MakeHuman assets, and MPFB places no licence on what it generates. The rest of the repository is MIT.
