"""Links: to 3dtrees.earth, and from the explore site's shared links back into Python."""

from __future__ import annotations

import json
import os
import re
import urllib.parse
import urllib.request
from dataclasses import dataclass, field

WEBSITE = "https://3dtrees.earth"


def dataset_url(dataset_id: int) -> str:
    """The Dataset's page and viewer on 3dtrees.earth."""
    return f"{WEBSITE}/datasets/{dataset_id}"


def catalog_url(platform: str | None = None, collection: str | None = None) -> str:
    """The 3dtrees.earth catalogue table, filtered as far as it can be (platform, collection)."""
    q = {"view": "table"}
    if platform:
        q["platform"] = platform
    if collection:
        q["collection"] = collection
    return f"{WEBSITE}/map?{urllib.parse.urlencode(q)}"


@dataclass
class View:
    """What a shared link holds: the snapshot, the selections, and the View it was made from."""

    id: str
    snapshot: str
    selections: list[dict] = field(default_factory=list)
    spec: dict | None = None
    title: str | None = None
    state: dict = field(default_factory=dict)


def server_of(link: str | None) -> str | None:
    """The origin of a site link (http://10.9.7.15:23310 for …/v/<id>), which serves its API."""
    m = re.match(r"(https?://[^/?#]+)", link or "")
    return m.group(1) if m else None


def from_link(link: str, server: str | None = None) -> View:
    """Load a link copied on the site (…/v/<id>) or a bare id."""
    m = re.search(r"/v/([0-9a-f]+)", link)
    vid = m.group(1) if m else link.strip()
    if server is None:
        server = os.environ.get("EXPLORE_SERVER")
        server = server or server_of(link)
        server = server or "http://localhost:23310"
    with urllib.request.urlopen(f"{server}/api/views/{vid}", timeout=30) as r:
        state = json.load(r)
    export = state.get("export") or {}
    return View(id=vid, snapshot=state["snapshot"], selections=state.get("selections", []), spec=export.get("spec"), title=export.get("title"), state=state)
