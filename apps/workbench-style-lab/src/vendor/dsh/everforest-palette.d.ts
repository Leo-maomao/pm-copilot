/** Dark Soft palette roles consumed by the workbench adapter. */
export function rampFor(
  scheme: 'dark',
  strength: 'soft',
): Readonly<
  Record<
    'bgDim' | 'bg0' | 'bg1' | 'bg2' | 'bg3' | 'bg4' | 'bg5' | 'bgVisual',
    string
  >
>;

export function foregroundFor(
  scheme: 'dark',
): Readonly<
  Record<
    | 'fg'
    | 'red'
    | 'orange'
    | 'yellow'
    | 'green'
    | 'blue'
    | 'purple'
    | 'statusline1',
    string
  >
>;
