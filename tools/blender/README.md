# Building the 3D human and garment patterns

The files in `public/models` and `public/garments` are generated. You only need this to change them.

1. Install Blender 5.2 and the [MPFB](https://extensions.blender.org/add-ons/mpfb/) extension 2.0.18.
2. Download the CC0 packs `makehuman_system_assets`, `shirts01` and `pants01` from `https://files.makehumancommunity.org/asset_packs/<name>/<name>_cc0.zip` and unzip each into a folder of the same name.
3. From [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox), download `Sports_Female_01`, `Sports_Female_02`, `Female_Adult_08`, `Sports_Male_04` and `Business_Male_06`. Put each character's `_facial.fbx` and its colour, normal and specular `.tga` files together in one folder named after the character.
4. Run, for `f` and `m`:

```bash
PACKS=/path/to/packs ROCKETBOX=/path/to/characters blender -b -P tools/blender/build_body.py -- f public
PACKS=/path/to/packs blender -b -P tools/blender/build_garments.py -- f public
PACKS=/path/to/packs blender -b -P tools/blender/build_dummy.py -- f public
PACKS=/path/to/packs blender -b -P tools/blender/build_wear.py -- f public /tmp/wear
```

5. Once both are done, make the garments' pictures and the light copy of each skeleton:

```bash
pnpm tsx tools/wear/pictures.mts /tmp/wear
pnpm tsx tools/lab/rig.mts
```

6. Lay the clothes flat and photograph them for the shop and for the try-on:

```bash
pnpm tsx tools/pictures/lay.mts /tmp/lay
blender -b -P tools/blender/flat_lay.py -- /tmp/lay /tmp/flat
pnpm tsx tools/pictures/pack.mts /tmp/flat
```

Run `pictures.mts` after every `build_wear.py`. Both crop to the same part of the source picture, so an old picture on a new garment shows its seams in the wrong place.

There are two bodies. The MakeHuman one is measured, simulated and collided with. `build_dummy.py` finishes it as a shop mannequin with a closed, calm face, and that is what visitors see first. `characters.py` warps a Rocketbox game character onto it, joint by joint and then surface to surface, and gives it the same bones and tape-measure morphs. So the people can be swapped without changing a single rating. The woman's chest, shoulders and upper arms are the measuring body's own skin with the character's colours baked onto it, because her source characters have gaps there.

`build_body.py` writes the rendered human with its measurement morphs and five moves, plus a light collision mesh with tape-measure lines. `build_garments.py` cuts single-layer patterns whose edges know how much of their length runs around the body.

`build_wear.py` takes modelled clothes, fits them to the same body and pins every point to the simulated sheet: which triangle, where on it, and how far off it. Only the garment's own folds are kept. How loosely it hangs is for the test to say.

## Licences

These scripts import MPFB, so they are GPL-3.0-or-later. The measuring body comes from CC0 MakeHuman assets, and MPFB places no licence on what it generates. The visible people come from Microsoft Rocketbox under the MIT licence, whose text is in `public/models/LICENSE-rocketbox.txt`. The rest of the repository is MIT.
