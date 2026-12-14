import { MobileConnectionsView } from "./mobile-connections-view";

export type MobileInstancesSurfaceProps = {
  onConnect: () => void;
  onActiveConnectionDeleted: () => void;
};

export function MobileInstancesSurface(props: MobileInstancesSurfaceProps) {
  return (
    <MobileConnectionsView
      mode="instances"
      onConnected={props.onConnect}
      onActiveConnectionDeleted={props.onActiveConnectionDeleted}
    />
  );
}
