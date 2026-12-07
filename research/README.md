# Research kit

Continue research from the explore site in marimo, with a coding agent that knows the data.

```bash
cd research && uv sync                                  # once
uv run explore-notebook http://localhost:23311/v/<id>   # a link from the site's notebook dialog
uv run marimo edit --watch notebooks/<name>.py          # your notebook, live
claude                                                  # in another terminal, here: reads AGENTS.md
```

`AGENTS.md` is the agent's briefing: the domain, the data, the kit and how to work in marimo.
`src/explore_kit` mirrors the site's categories, selection rules and outliers (`site/src/lib`).
