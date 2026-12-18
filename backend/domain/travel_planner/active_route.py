from typing import Any


def route_groups(graph: dict[str, Any]) -> list[dict[str, Any]]:
    return (graph.get("extensions") or {}).get("routeChoiceGroups") or []


def resolve_route(graph: dict[str, Any]) -> tuple[list[dict[str, Any]], set[str], bool]:
    """Return ordered active stages, their visit IDs and whether a branch needs a decision."""
    stages = sorted(graph.get("stages", []), key=lambda stage: stage.get("order", 0))
    groups = route_groups(graph)
    if not groups:
        return stages, {node["id"] for node in graph.get("nodes", []) if node.get("type") == "city"}, False

    stage_ids = {stage["id"] for stage in stages}
    choices = {item["groupId"]: item["optionId"] for item in (graph.get("selections") or {}).get("routes", [])}
    excluded: set[str] = set()
    paths: list[list[str]] = []
    for group in groups:
        group_id = group["id"]
        if group_id not in choices:
            return [], set(), True
        choice = choices[group_id]
        options = group["options"]
        selected = next((option for option in options if option["id"] == choice), None)
        chosen_ids = set(selected["stageIds"]) if selected else set()
        if selected and (not chosen_ids or not chosen_ids <= stage_ids):
            return [], set(), True
        if not selected and (choice is not None or group.get("required", True)):
            return [], set(), True
        if selected:
            paths.append(selected["stageIds"])
        excluded.update(stage_id for option in options for stage_id in option["stageIds"] if stage_id not in chosen_ids)

    if any(excluded.intersection(path) for path in paths):
        return [], set(), True

    active = [stage for stage in stages if stage["id"] not in excluded]
    by_id = {stage["id"]: stage for stage in active}
    for path in paths:
        ids = set(path)
        ordered = iter(by_id[stage_id] for stage_id in dict.fromkeys(path) if stage_id in by_id)
        active = [next(ordered) if stage["id"] in ids else stage for stage in active]
    cities = {stage[key] for stage in active for key in ("fromCityNodeId", "toCityNodeId")}
    return active, cities, False


def carry_route_choices(source: dict[str, Any], groups: list[dict[str, Any]]) -> list[dict[str, Any]]:
    previous = {group["id"]: group for group in route_groups(source)}
    current = {group["id"]: group for group in groups}
    result = []
    for choice in (source.get("selections") or {}).get("routes", []):
        group_id, option_id = choice["groupId"], choice["optionId"]
        if group_id not in previous or group_id not in current:
            continue
        if option_id is None:
            if current[group_id].get("required") is False:
                result.append(choice)
            continue
        paths = [
            next((option["stageIds"] for option in group["options"] if option["id"] == option_id), None)
            for group in (previous[group_id], current[group_id])
        ]
        if paths[0] and paths[0] == paths[1]:
            result.append(choice)
    return result
