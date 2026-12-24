# Third-party assets

Everything here may be used commercially and redistributed. The Rocketbox characters need their MIT notice kept, which is in `public/models/LICENSE-rocketbox.txt`. The rest is CC0.

## In use

| Asset | Used for | Author | Licence | Source |
|---|---|---|---|---|
| Rocketbox `Sports_Female_02`, `Sports_Female_01`, `Female_Adult_08` | The woman: face, hair and top; skin; jeans | Microsoft | MIT | https://github.com/microsoft/Microsoft-Rocketbox |
| Rocketbox `Sports_Male_04`, `Business_Male_06` | The man: face, hair and skin; shirt, trousers and shoes | Microsoft | MIT | https://github.com/microsoft/Microsoft-Rocketbox |
| MakeHuman base mesh | The hidden body that is measured and simulated | MakeHuman Community | CC0 | https://files.makehumancommunity.org/asset_packs/ |
| White Studio 06, 1K | Studio backdrop | Poly Haven | CC0 | https://polyhaven.com/a/white_studio_06 |
| Monochrome Studio 02, 1K | Softbox backdrop | Poly Haven | CC0 | https://polyhaven.com/a/monochrome_studio_02 |
| Photo Studio Loft Hall, 2K | Loft backdrop | Poly Haven | CC0 | https://polyhaven.com/a/photo_studio_loft_hall |
| Wooden Stool 01, 1K, packed as GLB | Seat in the sit test | Poly Haven | CC0 | https://polyhaven.com/a/wooden_stool_01 |

The backdrops are not stored as the original `.hdr` files. `tools/backdrops/pack.mts` packs each one into two WebP pictures and a small JSON file, which together are about 0.4 MB instead of 9.1 MB. To change one, download the `.hdr` from its source and run:

```bash
pnpm tsx tools/backdrops/pack.mts <in.hdr> public/backdrops <name>
```

## Checked and not used

- **MetaHuman:** Epic's own pages disagree on whether the character files may be served outside Unreal Engine.
- **Realistic people on Sketchfab:** need an account to download, and several come from tools whose terms the uploader may not be able to pass on.
- **Renderpeople free models:** the terms forbid sharing the raw files or serving them inside an app like this one.
- **Vitruvian Project:** CC0, but Blender only and built on a different mesh, so the measurement morphs, garment templates and fit results would all have to be remade.
