/** The options of a season picker: seasons still in play first, finished ones (archived) in their own group at the
 * bottom, so they're out of the way but a tap away. */
import { seasonsOf } from "../data/store";

export function SeasonOptions({ teamId, all = true }: { teamId?: string; all?: boolean }) {
  const ss = seasonsOf(teamId), open = ss.filter((s) => !s.archived), done = ss.filter((s) => s.archived);
  return <>
    {all && <option value="all">All seasons</option>}
    {open.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    {done.length > 0 && <optgroup label="Finished seasons">{done.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>}
  </>;
}
