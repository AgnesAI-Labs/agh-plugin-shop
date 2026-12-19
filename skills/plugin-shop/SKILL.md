---
name: plugin-shop
description: Search the AGH plugin catalogue and install, enable, inspect or reload AGH plugins through the plugin shop tools.
---

# Plugin shop

Use these tools when a user asks to find, install, inspect, enable or reload an AGH plugin.
All operations go through the documented `agh plugins` CLI, so the result the tool returns is the
CLI's own text — quote it rather than paraphrasing a success.

## Workflow

1. **Search** with `plugin_shop_catalog`. It queries the public npm registry for packages
   tagged with the `agh-plugin` or `agnes-plugin` keyword. Pass the user's phrase as `query`,
   not as a package name guess.
2. **List what is already installed** with `plugin_shop_installed` (`agh plugins tree list --json`).
   Never install a package the inventory already holds at the requested version.
3. **Inspect provenance** with `plugin_shop_provenance` for anything already installed. Report the
   recorded source before enabling or upgrading it.
4. **Install** with `plugin_shop_install` and a pinned spec, for example
   `@scope/name@1.2.3`. The tool runs `agh plugins add <spec> --yes`; installing is a reviewed
   mutation, so say what will be installed first.
5. **Enable** with `plugin_shop_enable`. Set `reload: "after"` only when the user wants the change
   live in the running host immediately.
6. **Reload** with `plugin_shop_reload` to apply enable/install changes without restarting.

## Rules

- A tool answer with `isError` is a failed operation, even when the text is long. Report the CLI's
  reason and do not retry blindly — a refused review, a missing network path and a bad spec all
  need different follow-ups.
- Never invent a package name, version or publisher. If the catalogue returns nothing, say so.
- Installing pulls third-party code into the user's host. Prefer pinned versions and read the
  provenance first.
