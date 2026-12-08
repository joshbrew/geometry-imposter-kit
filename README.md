# Geometry Impostor Kit

Bake indexed or unindexed triangle geometry into a sprite atlas with object-space normals and coverage. The kit can run independently of the game.

[Demo](https://geometry-imposter-kit.netlify.app/)

<img width="2736" height="1774" alt="image" src="https://github.com/user-attachments/assets/cb9eeea5-f333-43a7-902c-d589ebe1d487" />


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

The baker accepts a Babylon mesh or flat arrays of `positions`, optional `indices`, optional `normals`, and optional `colors` with three or four linear components per vertex in the 0–1 range. Geometry is baked in object coordinates around the origin. Omit normals to compute them from the triangles. Use `includeAlbedo: false` for a normal-and-coverage atlas when instance tint supplies color. The CPU bake has no rendering or DOM dependency. PNG export runs in a browser and returns blobs.

For Babylon rendering, `uploadGeometryImpostor` binds the baked buffers as linear textures. Use `selectGeometryImpostorView(x, y, z, atlas)` for CPU selection. For shaders, `IMPOSTOR_VIEW_GLSL` covers the default 26 views, and `IMPOSTOR_PROFILE_GLSL` supports all presets and custom bases. `geometry-impostor-kit/lod` provides a thin-instance partition with independent mesh-to-sprite and sprite-to-mesh thresholds in projected pixels.

## Run the viewer

Run `npm install` and `npm run build` from the kit root, then open `dist/index.html` in your browser. The output is a single HTML file that works offline. The root `index.html` is the source page used by the build.

## Use it in the app

1. Pick one of the five examples or use **Load geometry** to open a triangulated OBJ or geometry JSON file. You can also drop the file onto the preview. OBJ imports use geometry and optional vertex normals. Geometry JSON can include vertex colors.
2. Choose **8 turntable views**, **26 surrounding views**, or **62 detailed views**, then set **Pixels per sprite** anywhere from 8 to 256. For the turntable, orbit to the pose you want and click **Set first view**. The camera direction becomes the first tile and screen-up becomes the turntable axis.
3. Drag to orbit both previews and scroll to zoom. The highlighted tile shows which sprite the viewer picked. Use **Snap to baked view** to align the mesh and sprite angles, and move **Light angle** to check the baked normals.

## Export the PNG sheets

1. Choose a layout in **Sprite sheets**. **Two rows** packs every view into a tile. **Angle grid** keeps matching compass directions in columns and makes a narrower sheet at higher view counts.
2. Use **Albedo PNG** and **Normals PNG** to download the sheets individually, then get **Metadata JSON** for the tile rectangles, orientation basis, origin, and dimensions. **Export ZIP** downloads all three together.
3. In your renderer, select a view using the metadata and sample the same tile in both PNGs. Use alpha as coverage, load the normals as linear data, and transform the decoded object-space normal by the instance’s normal matrix before lighting. The PNG rectangles use top-left coordinates. Follow the metadata’s row order if your renderer uses bottom-left UVs.
