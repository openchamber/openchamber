import * as React from "react"
import { Menu as BaseMenu } from "@base-ui/react/menu"

import { useSafeAreaCollisionPadding } from "@/hooks/useSafeAreaCollisionPadding"

const BASE_UI_COLLISION_MARGIN = 5

export function MenuPositioner(props: Omit<React.ComponentProps<typeof BaseMenu.Positioner>, "collisionPadding">) {
  const collisionPadding = useSafeAreaCollisionPadding(true, BASE_UI_COLLISION_MARGIN)
  return <BaseMenu.Positioner collisionPadding={collisionPadding} {...props} />
}
