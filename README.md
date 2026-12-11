# Geometry Impostor Kit

Bake triangle geometry into multi-view sprite sheets with albedo, coverage, object-space normals, and optional depth, emissive, and metallic/roughness maps. The kit can run independently of the game.

[Demo](https://geometry-imposter-kit.netlify.app/)

<img width="1968" height="1672" alt="image" src="https://github.com/user-attachments/assets/f861155d-4f66-4c28-a4e0-7d2122c5cbc4" />


## API reference

```js
import {bakeGeometryImpostor} from 'geometry-impostor-kit';
import {exportImpostorAtlas} from 'geometry-impostor-kit/export';

const atlas = bakeGeometryImpostor({positions, indices}, {
  tileSize: 64,
  viewCount: 8,
  orientation: {firstView: [0, 0, 1], up: [0, 1, 0]},
});
const {albedo, normals, manifest} = await exportImpostorAtlas(atlas, {columns: 4});
```

The baker accepts a Babylon mesh or flat arrays of `positions`, optional `indices`, optional `normals`, and optional `colors` with three or four components per vertex in the 0–1 range. Geometry is baked around the origin. Omit normals to compute them from the triangles. Use `includeAlbedo: false` for a normal-and-coverage atlas when instance tint supplies color. The bake runs on the CPU without rendering or DOM access. PNG export runs in a browser and returns blobs.

### Bake textured geometry

```js
import {readBabylonImpostorGeometry} from 'geometry-impostor-kit/babylon';

const geometry = await readBabylonImpostorGeometry(meshes);
const textured = bakeGeometryImpostor(geometry, {
  tileSize: 96,
  viewCount: 62,
  includeDepth: true,
  includeEmissive: true,
  includeMaterials: true,
});
const {albedo, normals, depth, emissive, materials, manifest} =
  await exportImpostorAtlas(textured, {columns: 31});
```

`readBabylonImpostorGeometry(meshes)` copies loaded meshes, their current transforms, and supported materials into `{parts}` in a common coordinate space. It samples the base color, emissive, and glTF-style metallic/roughness textures. Alpha-masked materials produce cutouts. Alpha-blended materials use a cutoff approximation, and the normals come from the mesh geometry.

To supply textures directly, add `uvs` and any of `albedoTexture`, `emissiveTexture`, or `materialTexture` to a geometry part. Each texture takes `{width, height, pixels, uvs?, wrapU?, wrapV?}`. Supply RGBA8 bytes in row order with `v = 0` at the first row. Wrap modes are `0` for clamp, `1` for repeat (default), and `2` for mirror. `baseColor` and `emissive` multiply their texture colors. `roughness` and `metallic` multiply G and B in `materialTexture`. `alphaCutoff` tests the combined albedo alpha before a triangle writes to the depth buffer. Pass `{parts: [...]}` to bake several materials or meshes into the same sheet.

The three additional outputs are opt-in in code. `exportImpostorAtlas` returns `null` for each disabled map. `exportImpostorArchive` writes the enabled PNGs and `manifest.json` into a ZIP.

For Babylon rendering, `uploadGeometryImpostor` binds the baked buffers as linear textures. Use `selectGeometryImpostorView(x, y, z, atlas)` for CPU selection. For shaders, `IMPOSTOR_VIEW_GLSL` covers the default 26 views, and `IMPOSTOR_PROFILE_GLSL` supports all presets and custom bases. `geometry-impostor-kit/lod` provides a thin-instance partition with independent mesh-to-sprite and sprite-to-mesh thresholds in projected pixels.

## Run the viewer

Run `npm install` and `npm run build` from the kit root, then open `dist/index.html` in your browser. The output is a single HTML file that works offline. The root `index.html` is the source page used by the build.

## Use it in the app

1. Pick an example or use **Load model** to select a GLB, glTF, OBJ, STL, or geometry JSON file. For glTF with external buffers and images, or OBJ with an MTL and textures, select the companion files together. You can also drop the files onto the preview.
2. Choose **8 turntable views** or a surrounding preset with **26, 62, 114, 182, or 255 views**. The 255-view preset uses 23 headings at about 15.65° and 11 elevation bands at 15°, plus both poles. Set **Pixels per sprite** anywhere from 8 to 256. For the turntable, orbit to the pose you want and click **Set first view**. The camera direction becomes the first tile and screen-up becomes the turntable axis.
3. Drag to orbit both previews and scroll to zoom. Click a tile in any sheet to jump to that baked view. With a sheet focused, use the left and right arrow keys to step through views. Use **Snap to baked view** to align the mesh and sprite angles, and move **Light angle** to check the baked normals.
4. Start with **Textured crate · GLB** and orbit between baked angles. Toggle **Depth parallax** to see the sprite shift the crate's recessed panels and raised rails based on their baked depth. The light control also shows how the crate's emissive markings stay lit. The demo generates all five maps by default, and each optional output has a checkbox.

### Example assets

**Download example** saves the selected textured model from the viewer. The crate is one GLB with embedded textures. The OBJ example downloads as a ZIP with its material and image. Extract those files and select all three to re-import the panel.

- [Luna crate GLB](example/assets/luna-crate.glb)
- Survey panel [OBJ](example/assets/survey-panel.obj), [MTL](example/assets/survey-panel.mtl), and [albedo PNG](example/assets/crate-albedo.png)

## Export the PNG sheets

1. Choose a layout in **Sprite sheets**. **Compact grid** picks the closest-to-square rectangle with no empty slots. For example, 26 views fit into a 13 × 2 grid and 255 views fit into a 17 × 15 grid. **Angle grid** groups views by elevation and compass direction.
2. Use **PNG** on any sheet to download it individually. **Metadata JSON** provides tile rectangles, each view's basis, the bake origin, and dimensions. **Export ZIP** includes every enabled map and its metadata.
3. Select a view and sample the same tile in each sheet. Use alpha as coverage. Read normals, depth, and metallic/roughness as linear data. Apply the instance's normal matrix to the decoded object-space normal before lighting. PNG rectangles use top-left coordinates. Follow the metadata's row order if your renderer uses bottom-left UVs.

For a covered depth texel in a tile, compute `x = (2*u - 1)*extent` and `y = (1 - 2*v)*extent` from top-left tile coordinates normalized to 0–1. Decode `z = (2*r - 1)*radius` from the red channel. The surface point in source coordinates is `origin + right*x + up*y + direction*z` using the basis for that view. Each texel records the first surface visible from the baked direction, so depth parallax works best between nearby views.
