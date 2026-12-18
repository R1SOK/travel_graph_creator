from __future__ import annotations

from copy import deepcopy
from typing import Any


def _name(value: Any) -> str:
    return str(value or '').strip().casefold().replace('ё', 'е')


def apply_manual_draft_edits(draft: dict[str, Any], source_graph: dict[str, Any], previous_draft: dict[str, Any] | None) -> dict[str, Any]:
    """Keep explicit city removals and drawn connections ahead of model suggestions."""
    edits = (source_graph.get('extensions') or {}).get('manualEdits') or {}
    deleted = edits.get('deletedCities') or []
    added = [*(edits.get('addedStages') or []), *(edits.get('confirmedStages') or [])]
    confirmed = edits.get('confirmedCities') or []
    if not deleted and not added and not confirmed:
        return draft
    result = deepcopy(draft)

    def same_place(left: dict[str, Any], right: dict[str, Any]) -> bool:
        return _name(left.get('name')) == _name(right.get('name')) and (
            not left.get('country') or not right.get('country') or _name(left['country']) == _name(right['country'])
        )

    deleted = [item for item in deleted if isinstance(item, dict)]
    deleted_ids = {str(item.get('id')) for item in deleted}
    previous_nodes = {str(node.get('id')): node for node in (previous_draft or {}).get('nodes', []) if isinstance(node, dict)}
    distinct_visits = [
        node for node in [*previous_nodes.values(), *source_graph.get('nodes', [])]
        if isinstance(node, dict) and node.get('type') == 'city' and str(node.get('id')) not in deleted_ids
    ]
    unambiguous_removals = [item for item in deleted if not item.get('byIdOnly') and not any(same_place(item, visit) for visit in distinct_visits)]

    def removed(node: dict[str, Any]) -> bool:
        return str(node.get('id')) in deleted_ids or any(same_place(node, item) for item in unambiguous_removals)

    nodes = [node for node in result.get('nodes', []) if isinstance(node, dict) and not removed(node)]
    endpoints = list(confirmed)
    for item in added:
        if isinstance(item, dict):
            endpoints.extend((item.get('from'), item.get('to')))
    for endpoint in endpoints:
        if not isinstance(endpoint, dict) or removed(endpoint):
            continue
        endpoint_id = str(endpoint.get('id'))
        existing = next((node for node in nodes if str(node.get('id')) == endpoint_id), None)
        if (not existing or _name(existing.get('name')) != _name(endpoint.get('name'))) and endpoint_id in previous_nodes:
            nodes = [node for node in nodes if str(node.get('id')) != endpoint_id]
            nodes.append(deepcopy(previous_nodes[endpoint_id]))
    city_ids = {str(node.get('id')) for node in nodes}
    stages = [stage for stage in result.get('stages', []) if isinstance(stage, dict) and stage.get('fromCityNodeId') in city_ids and stage.get('toCityNodeId') in city_ids]
    for item in added:
        if not isinstance(item, dict) or not isinstance(item.get('stage'), dict):
            continue
        stage = item['stage']
        source, target = stage.get('fromCityNodeId'), stage.get('toCityNodeId')
        if source not in city_ids or target not in city_ids or any(existing.get('fromCityNodeId') == source and existing.get('toCityNodeId') == target for existing in stages):
            continue
        stages.append({
            'id': stage['id'], 'fromCityNodeId': source, 'toCityNodeId': target,
            'orderHint': stage.get('order', 0), 'departureDate': stage.get('departureDate'),
            'label': stage.get('label') or '', 'required': stage.get('required', True),
            'transportIntents': deepcopy((stage.get('extensions') or {}).get('transportIntents') or []),
        })
    stage_ids = {str(stage.get('id')) for stage in stages}
    groups = []
    for group in result.get('routeChoiceGroups', []):
        if not isinstance(group, dict):
            continue
        options = [option for option in group.get('options', []) if isinstance(option, dict) and option.get('stageIds') and all(stage_id in stage_ids for stage_id in option['stageIds'])]
        if len(options) >= 2:
            groups.append({**group, 'options': options})
    result.update(nodes=nodes, stages=stages, routeChoiceGroups=groups)
    trip = result.get('tripIntent')
    origins = {node.get('id') for node in nodes if node.get('role') == 'origin'}
    if isinstance(trip, dict) and trip.get('tripType') == 'round_trip' and origins and not any(stage.get('toCityNodeId') in origins for stage in stages):
        trip['tripType'] = 'multi_city' if len(stages) > 1 else 'one_way'
    return result
