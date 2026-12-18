"""Join the private host clock to BB runner monotonic timestamps."""
import collections
import json
import math
import statistics
import sys
from pathlib import Path

def stats(values):
    v=sorted(values)
    return dict(n=len(v),first=v[0],p50=statistics.median(v),p95=v[math.ceil(.95*len(v))-1],last=v[-1])

def verify_observations(cohort, post_state, exits, traces, edits, wave_end, quiet):
    expected = {row["actor"]: row["session"] for row in cohort}
    assert len(cohort) == len(expected) == len(set(expected.values()))
    assert set(exits) == set(expected) and set(edits) == set(expected.values())
    assert set(post_state) == {"eight-second", "post-wave", "after-quiet-pause"}
    used = set()
    for phase, observations in post_state.items():
        assert len(observations) == len(expected) and {row["actor"] for row in observations} == set(expected)
        for row in observations:
            actor = row["actor"]
            session = expected[actor]
            assert row["session"] == session and row["phase"] == phase and not row["findings"]
            assert row["revision"] == row["expected_revision"] == 2 and row["update_outcome"] == "exited"
            if phase == "eight-second":
                assert 8 <= row["started"]-exits[actor] <= row["observed"]-exits[actor] <= 10
                assert row["kind"] == "active" and row["probe_cpu_status"] == "thread"
            elif phase == "post-wave":
                assert wave_end <= row["started"] <= row["observed"] <= quiet["at"]
            else:
                assert quiet["at"] + quiet["seconds"] <= row["started"] <= row["observed"]
            matches = [x for x in traces[session] if x["event"] == "checked" and x["command"] == "status"
                       and row["started"]*1e9 <= x["ns"] <= row["observed"]*1e9]
            assert len(matches) == 1, (phase, actor, len(matches))
            trace, = matches
            key = (session, trace["ns"])
            assert key not in used
            used.add(key)
            assert trace["revision"] == 2 and not trace["quarantined"]
            assert trace["selection"] == row["selection"] == [3, 12, "backward"]
            assert trace["focused"] == row["focused"] and trace.get("generation") == row["generation"]
            edit = edits[session]
            assert all(trace[k] == edit[k] for k in ("valueHash", "form", "files"))
            assert trace["valueHash"]
            kind = row["kind"]
            assert trace["frozen"] == (kind == "frozen") and trace["parked"] == (kind == "parked")
            if kind == "active":
                assert row["checked"] == "current" and row["state_source"] == "current-dom"
                assert trace["verified"] and trace["focused"] and trace["sameRealm"]
                assert all(trace[k] == edit[k] for k in ("generation", "context"))
            else:
                source = {"frozen": "freeze-checkpoint", "parked": "park-checkpoint"}[kind]
                assert row["checked"] == "checkpoint-only" and row["state_source"] == source


def verify_activation(events, start, arm, wave):
    origin = round(start*1e9)
    activation, = [x for x in events if x["event"] == "activation"]
    requests = [x for x in events if x["ns"] >= origin and x["event"] == "request"
                and x["command"] == "edit"]
    first = requests[0]
    assert activation["wave"] == wave and activation["arm"] == arm and activation["releaseNs"] == origin
    assert first["parked"] and first["revision"] == 1
    assert first["session"] == activation["session"] and origin <= first["ns"] <= activation["ns"]
    priorities = [x for x in events if x["event"] == "priority"]
    releases = [x for x in events if x["event"] == "release"]
    waits = [x for x in events if x["event"] == "follower-wait"]
    resumed = [x for x in events if x["event"] == "follower-released"]
    if arm == "baseline":
        assert not (priorities or releases or waits or resumed)
        return
    assert arm == "warm-first-12"
    priority, = priorities
    release, = releases
    leader = first["session"]
    assert activation["ns"] <= priority["ns"] < release["ns"]
    assert priority["session"] == release["session"] == leader and priority["command"] == "edit"
    assert priority["deadline"] == release["deadline"] and release["reason"] in ("verifiedPNG", "deadline")
    wave_events = [x for x in events if x["ns"] >= origin]
    admissions = [x for x in wave_events if x["event"] == "admitted"]
    leader_admitted, = [x for x in admissions if x["session"] == leader]
    assert leader_admitted["warm"] and priority["ns"] <= leader_admitted["ns"] <= release["ns"]
    assert all(x["session"] == leader or x["ns"] >= release["ns"] for x in admissions)
    if release["reason"] == "verifiedPNG":
        shot, = [x for x in wave_events if x["session"] == leader and x["command"] == "shot"
                 and x["event"] == "checked" and x["verified"] and x["revision"] == 2]
        reply, = [x for x in wave_events if x["session"] == leader and x["command"] == "shot"
                  and x["event"] == "reply" and x["ok"] and x["revision"] == 2]
        assert release["command"] == "shot" and shot["ns"] <= release["ns"] <= reply["ns"]
    else:
        assert release["ns"] >= priority["deadline"]
    assert waits and len(waits) == len(resumed) == len({x["session"] for x in waits})
    for wait, unblocked in zip(waits, resumed):
        follower = wait["session"]
        assert follower != leader and unblocked["session"] == follower
        queued, = [x for x in wave_events if x["event"] == "queue" and x["session"] == follower]
        admitted, = [x for x in wave_events if x["event"] == "admitted" and x["session"] == follower]
        assert priority["ns"] <= queued["ns"] <= wait["ns"] <= release["ns"] <= unblocked["ns"] <= admitted["ns"]


def summarize(root, identity, count=50):
    def read(name):
        return [json.loads(line) for line in (root/(name+'.jsonl')).read_text().splitlines()]
    events=read('trial')
    barrier=read('barrier')
    start,=[x['at'] for x in barrier if x['event']=='release']
    final={x['actor']:x['at'] for x in barrier if x['event']=='result'}
    assert len(final)==count
    header=events[0]
    assert header['identity']==identity
    assert len([e for e in events if e['event']=='host'])==1
    after=[x for x in events if x['ns']>=start*1e9]
    rows=collections.defaultdict(list)
    for x in after:
        rows[x['session']].append(x)
    assert len(rows)==count
    verify_activation(events,start,header["arm"],root.name)
    measures=collections.defaultdict(list)
    active=peak=0
    for x in after:
        if x['event']=='admitted':active+=1
        if x['event']=='catalog-release':active-=1
        assert active>=0
        peak=max(active,peak)
    assert active==0
    assert peak<=12
    child=collections.Counter()
    warm=[]
    edits={}
    for session,items in rows.items():
        def one(event,**keys):
            matches=[x for x in items if x['event']==event and all(x.get(k)==v for k,v in keys.items())]
            assert len(matches)==1,(session,event,keys,len(matches))
            return matches[0]
        marks={k:one(k)['ns'] for k in ('queue','admitted','context','opened','reapplied','resumed','apply','applied')}
        released=one('catalog-release')['ns']
        assert marks['opened']<=released<=marks['reapplied']
        queue_ms=(marks['admitted']-marks['queue'])/1e6
        assert queue_ms==one('resumed')['phases']['catalogQueue']
        measures['catalog-slot-held'].append((released-marks['admitted'])/1e6)
        marks['png']=one('reply',command='shot',revision=2,ok=True)['ns']
        marks['edit']=one('reply',command='edit',revision=2,ok=True)['ns']
        marks['shot']=one('request',command='shot',revision=2)['ns']
        if one('admitted')['warm']:warm.append(session)
        checks=[one('checked',command=k,revision=2) for k in ['edit','shot']]
        edit_request=one('request',command='edit',revision=1)['ns']
        assert edit_request < checks[0]['ns'] < marks['edit'] < marks['shot'] < checks[1]['ns'] < marks['png']
        assert all(x['verified'] and not x['quarantined'] and x['focused'] and x['sameRealm']
                   and not x['frozen'] and not x['parked']
                   and x['selection']==[3,12,'backward'] and x['valueHash'] and
                   all(x[k]==checks[0][k] for k in ['valueHash','generation','form','context','files']) for x in checks)
        edits[session]=checks[0]
        for left,right in zip(list(marks)[:7],list(marks)[1:8]):
            measures[left+'-'+right].append((marks[right]-marks[left])/1e6)
        measures['shot-checkedPNG'].append((marks['png']-marks['shot'])/1e6)
        measures['release-checkedPNG'].append((marks['png']-start*1e9)/1e6)
        measures['edit-shot'].append((marks['shot']-marks['edit'])/1e6)
        for phase in ['reapply','edit']:
            c=one('compiled',phase=phase)
            d=one('dispatch',phase=phase)
            assert c['begin']==d['begin']
            measures[phase+'-compile'].append((c['ns']-c['begin'])/1e6)
            measures[phase+'-bundle'].append(c['bundleMs'])
            child[phase]+=sum(c['child'].values())
            if phase=='reapply':
                seed,=[x for x in events if x.get('session')==session and x['event']=='dispatch' and x['phase']=='edit' and x['ns']<start*1e9 and x['digest']==d['digest']]
                assert any(x.get('session')==session and x['event']=='compiled' and x['ns']<start*1e9 and x['begin']==seed['begin'] and x['hash']==c['hash'] for x in events)
    residency=read("residency")
    cohort,=[row["states"] for row in residency if row.get("phase")=="barrier-input"]
    quiet,=[row for row in residency if row.get("phase")=="quiet-pause-start"]
    assert quiet["seconds"] == 20
    exits={x["actor"]:x["at"] for x in barrier if x["event"]=="exit"}
    result=json.loads((root/"result.json").read_text())
    assert not result["errors"]
    verify_observations(cohort,result["post_state"],exits,rows,edits,max(final.values()),quiet)
    return dict(arm=header['arm'],warm=len(warm),peak=peak,release=[x['reason'] for x in after if x['event']=='release'],
                cliMs=stats((t-start)*1000 for t in final.values()),hostMs={k:stats(v) for k,v in measures.items()},
                childCpuSeconds=dict(child))

if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--identity", required=True)
    parser.add_argument("--smoke", action="store_true")
    args = parser.parse_args()
    print(json.dumps(summarize(args.folder, args.identity, 2 if args.smoke else 50), indent=2))
