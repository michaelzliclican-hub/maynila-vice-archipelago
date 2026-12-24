import type { GameMode } from './types';

function isTypingTarget(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    (el as HTMLElement).isContentEditable
  );
}

export class InputManager {
  private keys = new Set<string>();
  private justPressed = new Set<string>();
  private mouseDX = 0;
  private mouseDY = 0;
  private rightMouseDown = false;
  private leftMouseDown = false;
  private wheelDelta = 0;
  private canvas: HTMLCanvasElement;
  private gameMode: GameMode = 'play';
  private onToggleStudio?: () => void;
  private onQuickWeather?: (idx: number) => void;
  private onCycleCamera?: () => void;
  private onHorn?: () => void;
  private onFlip?: () => void;
  private onToggleSunglasses?: () => void;
  private onAddWantedStar?: () => void;
  private onClearWanted?: () => void;
  private onCycleRadio?: () => void;
  private onTogglePhotoMode?: () => void;
  private onEscape?: () => void;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks: {
      onToggleStudio?: () => void;
      onQuickWeather?: (idx: number) => void;
      onCycleCamera?: () => void;
      onHorn?: () => void;
      onFlip?: () => void;
      onToggleSunglasses?: () => void;
      onAddWantedStar?: () => void;
      onClearWanted?: () => void;
      onCycleRadio?: () => void;
      onTogglePhotoMode?: () => void;
      onEscape?: () => void;
    } = {},
  ) {
    this.canvas = canvas;
    this.onToggleStudio = callbacks.onToggleStudio;
    this.onQuickWeather = callbacks.onQuickWeather;
    this.onCycleCamera = callbacks.onCycleCamera;
    this.onHorn = callbacks.onHorn;
    this.onFlip = callbacks.onFlip;
    this.onToggleSunglasses = callbacks.onToggleSunglasses;
    this.onAddWantedStar = callbacks.onAddWantedStar;
    this.onClearWanted = callbacks.onClearWanted;
    this.onCycleRadio = callbacks.onCycleRadio;
    this.onTogglePhotoMode = callbacks.onTogglePhotoMode;
    this.onEscape = callbacks.onEscape;

    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    this.canvas.addEventListener('mousedown', this.handleMouseDown);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: true });
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
  }

  setGameMode(mode: GameMode): void {
    this.gameMode = mode;
    if (mode === 'studio' && document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'F1') {
      e.preventDefault();
      this.onToggleStudio?.();
      return;
    }

    if (e.code === 'Escape') {
      if (!e.repeat) {
        this.onEscape?.();
      }
      return;
    }

    if (isTypingTarget(document.activeElement)) {
      return;
    }

    if (e.code === 'F2') {
      e.preventDefault();
      this.onAddWantedStar?.();
      return;
    }
    if (e.code === 'F3') {
      e.preventDefault();
      this.onClearWanted?.();
      return;
    }

    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (!this.keys.has(e.code)) {
      this.justPressed.add(e.code);

      if (e.code === 'KeyC') {
        this.onCycleCamera?.();
      } else if (e.code === 'KeyH') {
        this.onHorn?.();
      } else if (e.code === 'KeyR' && this.gameMode === 'play') {
        this.onFlip?.();
      } else if (e.code === 'KeyG' && this.gameMode === 'play') {
        this.onToggleSunglasses?.();
      } else if (e.code === 'KeyB') {
        this.onCycleRadio?.();
      } else if (e.code === 'KeyP') {
        this.onTogglePhotoMode?.();
      } else if (e.code === 'Digit1') {
        this.onQuickWeather?.(0);
      } else if (e.code === 'Digit2') {
        this.onQuickWeather?.(1);
      } else if (e.code === 'Digit3') {
        this.onQuickWeather?.(2);
      } else if (e.code === 'Digit4') {
        this.onQuickWeather?.(3);
      }
    }

    this.keys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.justPressed.clear();
    this.rightMouseDown = false;
    this.leftMouseDown = false;
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (e.button === 2) {
      this.rightMouseDown = true;
    } else if (e.button === 0) {
      this.leftMouseDown = true;
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 2) this.rightMouseDown = false;
    if (e.button === 0) this.leftMouseDown = false;
  };

  private handleMouseMove = (e: MouseEvent): void => {
    const locked = document.pointerLockElement === this.canvas;
    const dragging = this.rightMouseDown || (this.leftMouseDown && e.target === this.canvas);
    if (locked || dragging) {
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    this.wheelDelta += e.deltaY;
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  consumePress(code: string): boolean {
    if (this.justPressed.has(code)) {
      this.justPressed.delete(code);
      return true;
    }
    return false;
  }

  consumeMouseDelta(): { dx: number; dy: number; wheel: number; isLooking: boolean } {
    const out = {
      dx: this.mouseDX,
      dy: this.mouseDY,
      wheel: this.wheelDelta,
      isLooking:
        document.pointerLockElement === this.canvas ||
        this.rightMouseDown ||
        this.leftMouseDown,
    };
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheelDelta = 0;
    return out;
  }

  endFrame(): void {
    this.justPressed.clear();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
  }
}
