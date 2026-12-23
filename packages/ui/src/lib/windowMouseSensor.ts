import type React from 'react';
import type { SensorInstance, SensorProps } from '@dnd-kit/core';

type Point = { x: number; y: number };

export interface WindowMouseSensorOptions {
  activationConstraint?: {
    distance: number;
  };
  onActivation?: (args: { event: MouseEvent }) => void;
}

const preventDefault = (event: Event) => {
  event.preventDefault();
};

const isEscapeKey = (event: KeyboardEvent): boolean => (
  event.key === 'Escape' || event.code === 'Escape'
);

export class WindowMouseSensor implements SensorInstance {
  autoScrollEnabled = true;

  private readonly props: SensorProps<WindowMouseSensorOptions>;
  private readonly doc: Document;
  private readonly win: Window;
  private readonly initialCoordinates: Point;
  private activated = false;
  private detached = false;
  private released = false;

  static activators = [{
    eventName: 'onMouseDown' as const,
    handler: ({ nativeEvent: event }: React.MouseEvent, { onActivation }: WindowMouseSensorOptions): boolean => {
      if (event.button !== 0) return false;
      onActivation?.({ event });
      return true;
    },
  }];

  constructor(props: SensorProps<WindowMouseSensorOptions>) {
    this.props = props;
    this.doc = props.event.target instanceof Node ? props.event.target.ownerDocument ?? document : document;
    this.win = this.doc.defaultView ?? window;
    const mouseEvent = props.event instanceof MouseEvent ? props.event : null;
    this.initialCoordinates = mouseEvent ? { x: mouseEvent.clientX, y: mouseEvent.clientY } : { x: 0, y: 0 };
    this.attach();
  }

  private attach() {
    this.doc.addEventListener('mousemove', this.handleMove, { passive: false });
    this.doc.addEventListener('mouseup', this.handleEnd);
    this.doc.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.win.addEventListener('blur', this.handleCancel);
    this.win.addEventListener('resize', this.handleCancel);
    this.win.addEventListener('keydown', this.handleKeyDown, true);
    this.win.addEventListener('dragstart', preventDefault);
    this.win.addEventListener('contextmenu', preventDefault);

    const constraint = this.props.options.activationConstraint;
    if (constraint && constraint.distance > 0) {
      this.props.onPending(this.props.active, constraint, this.initialCoordinates);
      return;
    }
    this.handleStart();
  }

  private detach(suppressNextClick: boolean) {
    if (this.detached) return;
    this.detached = true;
    this.doc.removeEventListener('mousemove', this.handleMove);
    this.doc.removeEventListener('mouseup', this.handleEnd);
    this.doc.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.doc.removeEventListener('selectionchange', this.clearSelection);
    this.win.removeEventListener('blur', this.handleCancel);
    this.win.removeEventListener('resize', this.handleCancel);
    this.win.removeEventListener('keydown', this.handleKeyDown, true);
    this.win.removeEventListener('dragstart', preventDefault);
    this.win.removeEventListener('contextmenu', preventDefault);

    if (suppressNextClick) {
      this.doc.addEventListener('pointerdown', this.disarmClick, true);
      this.doc.addEventListener('mousedown', this.disarmClick, true);
      this.doc.addEventListener('keydown', this.disarmReleasedClick, true);
      return;
    }
    this.disarmClick();
  }

  private handleStart() {
    this.activated = true;
    this.doc.addEventListener('mouseup', this.handleRelease, true);
    this.doc.addEventListener('click', this.stopClick, true);
    this.clearSelection();
    this.doc.addEventListener('selectionchange', this.clearSelection);
    this.props.onStart(this.initialCoordinates);
  }

  private handleMove = (event: MouseEvent) => {
    if ((event.buttons & 1) === 0) {
      this.handleCancel();
      return;
    }
    const coordinates = { x: event.clientX, y: event.clientY };
    if (!this.activated) {
      const constraint = this.props.options.activationConstraint;
      const delta = {
        x: this.initialCoordinates.x - coordinates.x,
        y: this.initialCoordinates.y - coordinates.y,
      };
      if (constraint && Math.hypot(delta.x, delta.y) < constraint.distance) {
        this.props.onPending(this.props.active, constraint, this.initialCoordinates, delta);
        return;
      }
      this.handleStart();
      return;
    }
    if (event.cancelable) event.preventDefault();
    this.props.onMove(coordinates);
  };

  private handleEnd = () => {
    if (this.detached) return;
    this.detach(this.activated);
    if (!this.activated) this.props.onAbort(this.props.active);
    this.props.onEnd();
  };

  private handleCancel = () => {
    if (this.detached) return;
    this.detach(this.activated);
    if (!this.activated) this.props.onAbort(this.props.active);
    this.props.onCancel();
  };

  private handleKeyDown = (event: KeyboardEvent) => {
    if (!isEscapeKey(event)) return;
    if (this.activated) {
      event.preventDefault();
      event.stopPropagation();
    }
    this.handleCancel();
  };

  private handleVisibilityChange = () => {
    if (this.doc.visibilityState === 'hidden') this.handleCancel();
  };

  private clearSelection = () => {
    this.doc.getSelection()?.removeAllRanges();
  };

  private handleRelease = (event: MouseEvent) => {
    if (event.button === 0) this.released = true;
  };

  private stopClick = (event: MouseEvent) => {
    if (this.detached && !this.released) return;
    event.stopPropagation();
    if (this.released) this.disarmClick();
  };

  private disarmReleasedClick = () => {
    if (this.released) this.disarmClick();
  };

  private disarmClick = () => {
    this.doc.removeEventListener('mouseup', this.handleRelease, true);
    this.doc.removeEventListener('click', this.stopClick, true);
    this.doc.removeEventListener('pointerdown', this.disarmClick, true);
    this.doc.removeEventListener('mousedown', this.disarmClick, true);
    this.doc.removeEventListener('keydown', this.disarmReleasedClick, true);
  };
}
