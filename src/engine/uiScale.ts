/** Resolution-independent UI scale for map overlays (sprites, labels, pills, outlines, glows):
 *  1 at the final 1080x1920 / 1920x1080 export, 0.35 in a 0.35-scale preview, 2 at 4K. Preview and render therefore match. */
export const uiScale = (width: number, height: number) => Math.max(width, height) / 1920;
