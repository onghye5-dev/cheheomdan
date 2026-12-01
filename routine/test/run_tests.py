#!/usr/bin/env python3
"""engine.js + test/test.js 를 V8(MiniRacer)에서 실행한다. Node가 없는 환경용 러너."""
import sys, io
from py_mini_racer import py_mini_racer

BASE = "/workspace/cheheomdan-repo/routine"

ctx = py_mini_racer.MiniRacer()
ctx.eval("""
var __logs = [];
var console = {
  log: function(){ __logs.push([].slice.call(arguments).join(' ')); },
  error: function(){ __logs.push([].slice.call(arguments).join(' ')); }
};
var __exit = 0;
var process = { exit: function(c){ __exit = c; }, argv: [] };
""")

engine = open(BASE + "/engine.js", encoding="utf-8").read()
test = open(BASE + "/test/test.js", encoding="utf-8").read()

ctx.eval(engine)
ctx.eval("var __engine = (typeof RoutineEngine !== 'undefined') ? RoutineEngine : module.exports;")
ctx.eval("var require = function(p){ if(String(p).indexOf('engine') >= 0) return __engine; throw new Error('cannot require ' + p); };")

err = None
try:
    ctx.eval(test)
except Exception as e:  # noqa
    err = str(e)

out = ctx.eval("__logs.join('\\n')")
print(out)
if err:
    print("\n[EXCEPTION]", err[:3000])
sys.exit(1 if (err or ctx.eval("__exit") != 0) else 0)
