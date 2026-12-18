import {signal} from "nsh";
import {t} from "./src/lib/i18n";
export function Fixture({Component,state:s}){
  const query=signal(s.value);
  return <Component testID={s.id} value={query()} quiet={s.quiet} mobile={s.mobile}
    placeholder={t("sessions.sidebar.header.search.placeholder")} clearLabel={t("sessions.sidebar.header.search.clear")}
    onSearch={q=>query.set(q)}/>;
}
