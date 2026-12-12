from copy import deepcopy
from uuid import UUID

from services.travel_planner.draft_hydrator import hydrate_llm_draft
from services.travel_planner.graph_projection import draft_graph_projector
from services.travel_planner.schema_validator import TravelSchemaValidator
from tests.factories import make_llm_draft, make_valid_draft

STREAM = UUID('12345678-1234-5678-1234-567812345678')
VIBE = {'summary': 'Море и немного открытий', 'stated': ['море', 'пара экскурсий'],
        'inferred': ['спокойный темп'], 'avoid': ['частые переезды']}


def test_model_vibe_is_projected_and_confirmed_state_survives_unrelated_changes():
    draft = make_valid_draft()
    draft['tripIntent']['vibe'] = deepcopy(VIBE)
    graph = draft_graph_projector.project(draft=draft, source_graph={}, stream_id=STREAM,
                                           source_message='Море и пара экскурсий')
    assert graph['extensions']['vibe']['status'] == 'suggested'
    assert graph['extensions']['vibe']['sourceText'] == 'Море и пара экскурсий'
    assert TravelSchemaValidator().validate_graph(graph) == []
    graph['extensions']['vibe']['status'] = 'confirmed'
    next_graph = draft_graph_projector.project(draft=draft, source_graph=graph, stream_id=STREAM,
                                                source_message='В сентябре')
    assert next_graph['extensions']['vibe']['status'] == 'confirmed'
    assert next_graph['extensions']['vibe']['sourceText'] == 'Море и пара экскурсий'
    updated = deepcopy(draft)
    updated['tripIntent']['vibe']['summary'] = 'Больше архитектуры'
    changed = draft_graph_projector.project(draft=updated, source_graph=next_graph, stream_id=STREAM,
                                             source_message='Больше архитектуры')
    assert changed['extensions']['vibe']['status'] == 'suggested'
    assert changed['extensions']['vibe']['sourceText'] == 'Больше архитектуры'


def test_old_model_omission_preserves_vibe_and_old_draft_needs_no_migration():
    draft = make_valid_draft()
    assert TravelSchemaValidator().validate_graph(draft_graph_projector.project(draft=draft, source_graph={}, stream_id=STREAM)) == []
    draft['tripIntent']['vibe'] = deepcopy(VIBE)
    hydrated = hydrate_llm_draft(make_llm_draft(), previous_draft=draft)
    assert hydrated['tripIntent']['vibe'] == VIBE
    assert hydrated['tripIntent']['vibe'] is not draft['tripIntent']['vibe']
