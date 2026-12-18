import {useState} from "react";
import {Switch} from "@/components/ui/switch";

export function Fixture({state}){
  const [checked,setChecked]=useState(state.checked);
  return <Switch data-testid={state.id} checked={checked} aria-label="Notifications" onCheckedChange={setChecked}/>;
}
