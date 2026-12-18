import {useState} from "react";
import {SessionSearchInput} from "@/components/session/SessionSearchInput";
import {dict} from "@/lib/i18n/messages/en";
export function Fixture({state:s}){
  const [query,set]=useState(s.value);
  return <SessionSearchInput value={query} quiet={s.quiet} mobile={s.mobile}
    placeholder={dict["sessions.sidebar.header.search.placeholder"]} clearLabel={dict["sessions.sidebar.header.search.clear"]}
    onSearch={set}/>;
}
