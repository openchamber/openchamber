export type SurfaceProps = {
  directory: string | null;
  testID?: string;
};

export type ReceivedPagesSurfaceProps = SurfaceProps & {
  receivedId?: string | null;
};
