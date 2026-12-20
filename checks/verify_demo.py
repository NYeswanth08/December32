"""Run the starter checks, or add --api http://127.0.0.1:8787 for a running local API."""
from pathlib import Path
import argparse
import json
import sys
from urllib.request import Request, build_opener, HTTPRedirectHandler, ProxyHandler
from urllib.parse import urlsplit
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parents[1]

def read(stem):
    return json.loads((ROOT / "contract" / (stem + ".json")).read_text(encoding="utf-8"))

def require(ok, why):
    if not ok:
        raise AssertionError(why)

def compare(expected, observed, path="response"):
    if isinstance(expected, dict):
        require(isinstance(observed, dict), path + " must be a JSON object")
        for key, value in expected.items():
            require(key in observed, path + "." + key + " is missing")
            compare(value, observed[key], path + "." + key)
    else:
        require(observed == expected, f"{path} expected {expected!r}, received {observed!r}")

def offline():
    sys.path.insert(0,str(ROOT / "backend"))
    import december32 as solver
    choices = list(solver.candidates())
    require(len(choices) == len(set(choices)) == 672, "Candidate count changed")
    require(all(len(c)==5 and len({s.split()[0] for s in c})==5 for c in choices), "Five distinct days required")
    for scenario in ("score","weekend"):
        event={"weeks":read("plan-request")["weeks"] + read(scenario+"-request")["weeks"]}
        got=solver.lambda_handler(event,None)
        compare(read("plan-response"),got)
        compare(read(scenario+"-response"),got["unseen_weeks_5_and_6"])
        print("PASS",scenario,"and frozen plan")
    for unavailable,expected in (([],10),(sorted(solver.ALL),0)):
        pair=solver.lambda_handler({"weeks":[unavailable]*6},None)["unseen_weeks_5_and_6"]
        require(all(v["sessions_that_fit"]==expected for v in pair.values()),"Extreme availability")
    for event in ({"weeks":[]},{"weeks":[["Sun 33:00"]]*6},{"weeks":[["Tue 19:00"]*2]*6}):
        try:
            solver.lambda_handler(event,None)
        except ValueError:
            continue
        raise AssertionError("Invalid input was accepted")
    print("PASS candidate count, capacities and invalid data")
    print("Scope: local Python only. No server, browser or AWS service was tested.")

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def api(base):
    url=urlsplit(base)
    require(url.scheme=="http" and url.hostname in ("127.0.0.1","localhost")
            and not url.username and not url.password and not url.query and not url.fragment
            and url.path in ("","/"), "Use a local HTTP origin, e.g. http://127.0.0.1:8787")
    opener=build_opener(ProxyHandler({}), NoRedirect())
    def call(route,data=None,invalid=False):
        req=Request(base.rstrip("/")+"/api/"+route,
                    data=None if data is None else json.dumps(data).encode(),
                    headers={"Content-Type":"application/json"})
        try:
            answer=opener.open(req,timeout=40)
        except HTTPError as err:
            answer=err
        with answer:
            require(answer.status in ((400,422) if invalid else (200,)), f"{route} HTTP {answer.status}")
            obj=json.loads(answer.read())
            if invalid:
                require(isinstance(obj.get("error"),str) and obj["error"].strip(),"Missing error")
            return obj
    health=call("health")
    require(health.get("ok") is True and health.get("mode") in ("local","sam","lambda"),"Health response")
    result=call("plan",read("plan-request"))
    compare(read("plan-response"),result)
    for scenario in ("score","weekend"):
        payload=read(scenario+"-request")
        payload.update({key:result[key] for key in ("original","revised")})
        compare(read(scenario+"-response"),call("score",payload))
    call("plan",{"weeks":[[]]*6},invalid=True)
    call("plan",{"weeks":[[]]*4,"eventTitle":"synthetic"},invalid=True)
    bad=read("score-request")
    bad["revised"][0]=bad["revised"][1]
    call("score",bad,invalid=True)
    blocked=call("plan",{"weeks":[[]]*4})
    require(blocked["revised"]==blocked["original"],"All-free weeks should preserve original")
    print("PASS local HTTP fixtures, varied input and invalid requests.")
    print("Server reports",health["mode"],"— verify runtime independently before making AWS claims.")

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api",help="Run against the local HTTP API instead of the starter")
    args=parser.parse_args()
    api(args.api) if args.api else offline()
