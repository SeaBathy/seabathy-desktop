// Survey files with empty blocks left out ("sparse" GeoTIFFs, as GDAL and many data services write
// them): geotiff.js fails on those blocks, so they are filled in here as no depth.

/** Makes [image]'s missing blocks read as its no-data value, or as NaN (0 for whole numbers) when it has none. Answers [image]. */
export function withEmptyBlocks(image) {
  const { TileByteCounts, StripByteCounts } = image.fileDirectory;
  const counts = TileByteCounts || StripByteCounts;
  if (!counts || !Array.prototype.some.call(counts, (n) => !n)) return image;
  const perRow = Math.ceil(image.getWidth() / image.getTileWidth());
  const perColumn = Math.ceil(image.getHeight() / image.getTileHeight());
  const read = image.getTileOrStrip.bind(image);
  const blocks = new Map(); // height -> block
  const empty = (height) => {
    if (blocks.has(height)) return blocks.get(height);
    const size = image.getSampleByteSize(0);
    const samples = image.planarConfiguration === 2 ? 1 : image.getSamplesPerPixel();
    const data = new ArrayBuffer(image.getTileWidth() * height * samples * size);
    const view = new DataView(data);
    const float = image.getSampleFormat(0) === 3;
    const value = image.getGDALNoData() ?? (float ? NaN : 0);
    const set = float ? { 4: 'setFloat32', 8: 'setFloat64' }[size] : { 1: 'setInt8', 2: 'setInt16', 4: 'setInt32' }[size];
    if (set) for (let at = 0; at < data.byteLength; at += size) view[set](at, value, image.littleEndian);
    blocks.set(height, data);
    return data;
  };
  image.getTileOrStrip = async (x, y, sample, ...rest) => {
    const index = y * perRow + x + (image.planarConfiguration === 2 ? sample * perRow * perColumn : 0);
    return counts[index] ? read(x, y, sample, ...rest) : { x, y, sample, data: empty(image.getBlockHeight(y)) };
  };
  return image;
}
