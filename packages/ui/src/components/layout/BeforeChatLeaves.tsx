import React from 'react';

type Props = {
  chatId: string | null;
  onBeforeLeave: () => void;
  children: React.ReactNode;
};

export class BeforeChatLeaves extends React.Component<Props> {
  getSnapshotBeforeUpdate(previous: Props) {
    if (previous.chatId !== null && previous.chatId !== this.props.chatId) previous.onBeforeLeave();
    return null;
  }

  componentDidUpdate() {
    // React requires the paired lifecycle for getSnapshotBeforeUpdate.
  }

  render() {
    return this.props.children;
  }
}
