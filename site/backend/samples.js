// SPDX-License-Identifier: MIT OR Apache-2.0
// Hosted build only: a few photos for trying the editor without your own at
// hand. They come with this site, and only when asked for. Who took them is in
// site/public/samples/CREDITS.md.

const PHOTOS = ['surfers', 'coast-road', 'shoreline', 'surf', 'beach-fire', 'sundown', 'wave'];

export const makeSamples = () => Promise.all(PHOTOS.map(async (name) => {
  const response = await fetch(`/samples/${name}.jpg`);
  if (!response.ok) throw new Error('The sample photos couldn’t be loaded. Check your connection and try again.');
  return new File([await response.blob()], `Sample ${name.replace('-', ' ')}.jpg`, { type: 'image/jpeg' });
}));
