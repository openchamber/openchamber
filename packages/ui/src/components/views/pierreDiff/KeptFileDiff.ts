import { VirtualizedFileDiff } from '@pierre/diffs';

const isSkippedOrHidden = (element: HTMLElement): boolean => (
  element.isConnected && 'checkVisibility' in element && !element.checkVisibility()
);

export class KeptFileDiff<LAnnotation> extends VirtualizedFileDiff<LAnnotation> {
  private keptWhileHidden = false;

  override setVisibility(visible: boolean): void {
    if (!visible && this.fileContainer && isSkippedOrHidden(this.fileContainer)) {
      this.keptWhileHidden = true;
      return;
    }
    const kept = this.keptWhileHidden;
    this.keptWhileHidden = false;
    if (!(visible && kept)) super.setVisibility(visible);
  }
}
