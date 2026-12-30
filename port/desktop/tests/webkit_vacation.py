#!/usr/bin/python3
"""WebKitGTK smoke and screenshots. Only for the disposable R11 CI fixture."""
import json
import os
import time
import urllib.request
from pathlib import Path

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gdk, GLib, Gtk, WebKit2

ORIGIN = "http://127.0.0.1:8779"


def api(path, body=None):
    req = urllib.request.Request(
        ORIGIN + "/api/" + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Content-Type": "application/json", "X-R11-View": "autograf"},
    )
    with urllib.request.urlopen(req, timeout=5) as resp:
        return json.load(resp)


def fixture():
    root = Path(os.environ["RUNNER_TEMP"])
    if (os.environ.get("GITHUB_ACTIONS") != "true" or
            Path(os.environ["XDG_DATA_HOME"]) != root / "r11-webkit-synthetic"):
        raise RuntimeError("Requires an isolated CI data directory")
    people = api("state")["data"]["employees"]
    if [e["tab_no"] for e in people] != ["990001"]:
        raise RuntimeError("Unexpected test profile")
    api("employee/batch", {"employees": [{
        "tab_no": "9202", "full_name": "Учебная Анна Сергеевна",
        "week_hours": 40, "shift_hours": 11, "hire_date": "2026-12-01", "gender": "F",
        "position": "механик", "unit": "АК №2", "collection_point": "Сургут",
        "schedule_type": "Сург-Тал-Сург 16",
    }]})
    for i in range(1, 32):
        api("day/save", {
            "TabNo": "9202", "Date": f"2026-12-{i:02}",
            "Plan": "В" if i < 18 else "ДП" if i == 18 else "11",
            "PlanHours": 11 if i > 18 else 0,
        })
    out = root / "r11-vacation-images"
    out.mkdir(exist_ok=True)
    return out


class Screen:
    def __init__(self):
        self.window = Gtk.Window()
        self.window.set_default_size(1820, 950)
        self.view = WebKit2.WebView()
        self.window.add(self.view)
        self.window.show_all()
        self.view.load_uri(ORIGIN + "/r11")

    def pause(self, ms):
        loop = GLib.MainLoop()
        GLib.timeout_add(ms, loop.quit)
        loop.run()

    def evaluate(self, expression):
        result = []
        loop = GLib.MainLoop()

        def done(view, task, data):
            try:
                result.append(view.evaluate_javascript_finish(task).to_string())
            except Exception as exc:
                result.append(exc)
            loop.quit()

        self.view.evaluate_javascript(expression, -1, None, None, None, done, None)
        loop.run()
        if isinstance(result[0], Exception):
            raise result[0]
        return result[0]

    def wait(self, condition):
        deadline = time.monotonic() + 12
        while time.monotonic() < deadline:
            self.pause(180)
            if self.evaluate("Boolean(" + condition + ")") == "true":
                return
        raise RuntimeError("Failed condition: " + condition)

    def screenshot(self, file):
        self.pause(500)
        win = self.window.get_window()
        buf = Gdk.pixbuf_get_from_window(win, 0, 0, win.get_width(), win.get_height())
        buf.savev(str(file), "png", [], [])


def main():
    out = fixture()
    screen = Screen()
    screen.wait("typeof state !== 'undefined' && state?.data?.employees?.length === 2")
    screen.evaluate("""
        agYear=2026; agMonth=12; agView='year'; agSection='graph';
        go('autograf'); agSetTab('9202');
        agRange=['2026-12-19','2026-12-22']; selectedDate='2026-12-21'; render();
        window.confirm=()=>true;
        window.otCell=()=>document.querySelector('[data-agdate="2026-12-21"] .v');
        window.otTotal=(p,n)=>monthStats().planH===p &&
          accNorm(agEmployee(),agYear,accPeriod(agEmployee(),agYear))===n;
        document.getElementById('vacfrom').value='2026-12-21';
        document.getElementById('vacdays').value='5';
        document.querySelector('button[onclick="calcVacation()"]').click();
        true
    """)
    screen.wait("otTotal(143,176) && otCell().textContent==='11' && "
                "document.getElementById('vacationPreviewBox')?.textContent"
                ".includes('план 88 ч · норма 136 ч · баланс -48 ч')")
    screen.evaluate("document.getElementById('vacationPreviewBox').scrollIntoView({block:'center'}); true")
    screen.pause(3500)
    screen.screenshot(out / "ot-preview.png")
    screen.evaluate("document.querySelector('#vacationPreviewBox .primary').click(); true")
    screen.wait("otTotal(88,136) && otCell().textContent==='ОТ' && "
                "document.querySelector('.range-stats')?.textContent.includes('Часы графика 22 ч')")
    screen.evaluate("otCell().scrollIntoView({block:'center'}); true")
    screen.pause(3600)
    screen.screenshot(out / "ot-saved.png")
    screen.evaluate("document.querySelector('.event-row .danger').scrollIntoView({block:'center'}); true")
    screen.pause(1400)
    screen.screenshot(out / "ot-delete.png")
    screen.evaluate("""document.querySelector('button[onclick^="deleteEvent("]').click(); true""")
    screen.wait("otTotal(143,176) && otCell().textContent==='11' && "
                "document.querySelector('.range-stats')?.textContent.includes('Часы графика 44 ч')")
    if any(e["event_type"] == "VACATION" for e in (api("state")["data"]["events"] or [])):
        raise RuntimeError("Vacation still present after removal")
    print("WebKitGTK vacation preview, save, range and delete passed")


if __name__ == "__main__":
    main()
