export async function enterFullscreenLandscape(
  container: HTMLElement | null,
  video?: HTMLVideoElement | null
): Promise<'native' | 'css'> {
  const anyEl = container as
    | (HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void })
    | null;
  const anyVideo = video as
    | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
    | null;

  let nativeFs = false;
  if (anyEl?.requestFullscreen) {
    try {
      await anyEl.requestFullscreen();
      nativeFs = true;
    } catch {
      nativeFs = false;
    }
  } else if (anyEl?.webkitRequestFullscreen) {
    try {
      await anyEl.webkitRequestFullscreen();
      nativeFs = true;
    } catch {
      nativeFs = false;
    }
  }

  if (!nativeFs && anyVideo?.webkitEnterFullscreen) {
    try {
      anyVideo.webkitEnterFullscreen();
      nativeFs = true;
    } catch {
      nativeFs = false;
    }
  }

  let lockedLandscape = false;
  try {
    const orient = screen?.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    if (orient?.lock) {
      await orient.lock('landscape');
      lockedLandscape = true;
    }
  } catch {
    lockedLandscape = false;
  }

  const isPortrait =
    typeof window !== 'undefined' && window.innerHeight > window.innerWidth;
  if (!lockedLandscape && isPortrait) {
    return 'css';
  }
  return nativeFs ? 'native' : 'css';
}

export async function lockLandscapeIfFullscreen(): Promise<boolean> {
  try {
    const orient = screen?.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    if (orient?.lock) {
      await orient.lock('landscape');
      return true;
    }
  } catch {
    // ignore if browser/device blocks orientation lock
  }
  return false;
}

export async function exitFullscreenLandscape(): Promise<void> {
  try {
    screen?.orientation?.unlock?.();
  } catch {
    // ignore
  }
  const anyDoc = document as Document & {
    webkitExitFullscreen?: () => Promise<void> | void;
    webkitFullscreenElement?: Element | null;
  };
  if (document.fullscreenElement || anyDoc.webkitFullscreenElement) {
    try {
      if (document.exitFullscreen) {
        await document.exitFullscreen();
      } else if (anyDoc.webkitExitFullscreen) {
        await anyDoc.webkitExitFullscreen();
      }
    } catch {
      // ignore
    }
  }
}
