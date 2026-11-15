/**
 * Post-render hook: functions here run right after each 3D frame is drawn, while the WebGL
 * canvas still holds that frame (no preserveDrawingBuffer needed). Used by the match recorder.
 * Kept free of three.js so the recorder can import it cheaply.
 */
export const frameTaps = new Set<(canvas: HTMLCanvasElement) => void>();
