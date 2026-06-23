import type Konva from 'konva'

/** Shared handle to the live Konva stage, so the editor can export it to PNG. */
export const stageHandle: { current: Konva.Stage | null } = { current: null }
