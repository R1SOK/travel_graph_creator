from copy import deepcopy

from domain.travel_planner.semantic_validation import validate_travel_draft_semantics
from services.travel_planner.manual_edits import apply_manual_draft_edits
from tests.factories import make_transport_intent, make_valid_draft


def test_deleted_city_is_removed_from_model_response_before_search():
    previous = make_valid_draft()
    model_draft = deepcopy(previous)
    model_draft['nodes'][1]['id'] = 'new_phuket'
    model_draft['stages'][0]['toCityNodeId'] = 'new_phuket'
    model_draft['stages'][1]['fromCityNodeId'] = 'new_phuket'
    source = {'extensions': {'manualEdits': {'deletedCities': [{'id': 'city_phuket', 'name': 'Пхукет', 'country': 'Таиланд'}]}}}
    result = apply_manual_draft_edits(model_draft, source, previous)
    assert [node['id'] for node in result['nodes']] == ['city_samara']
    assert result['stages'] == []
    assert result['tripIntent']['tripType'] == 'one_way'
    assert validate_travel_draft_semantics(result, previous_draft=previous) == []
    assert len(model_draft['nodes']) == 2


def test_drawn_connection_and_confirmed_city_survive_model_omission():
    previous = make_valid_draft()
    incoming = deepcopy(previous)
    incoming['stages'] = incoming['stages'][:1]
    incoming['tripIntent']['tripType'] = 'one_way'
    stage = {'id': 'manual:return', 'fromCityNodeId': 'city_phuket', 'toCityNodeId': 'city_samara', 'order': 1,
             'departureDate': '2026-09-10', 'label': 'Пхукет — Самара', 'required': True,
             'extensions': {'transportIntents': [make_transport_intent('manual:return:transport', mode='other')]}}
    source = {'extensions': {'manualEdits': {'addedStages': [{'stage': stage, 'from': {'id': 'city_phuket', 'name': 'Пхукет'}, 'to': {'id': 'city_samara', 'name': 'Самара'}}]}}}
    result = apply_manual_draft_edits(incoming, source, previous)
    assert any(item['id'] == 'manual:return' for item in result['stages'])
    assert validate_travel_draft_semantics(result, previous_draft=previous) == []


def test_confirmed_city_keeps_its_connected_stage_when_model_omits_it():
    previous = make_valid_draft()
    incoming = deepcopy(previous)
    incoming['nodes'] = incoming['nodes'][:1]
    incoming['stages'] = []
    incoming['tripIntent']['tripType'] = 'one_way'
    old_stage = previous['stages'][0]
    stage = {'id': old_stage['id'], 'fromCityNodeId': old_stage['fromCityNodeId'], 'toCityNodeId': old_stage['toCityNodeId'],
             'order': old_stage['orderHint'], 'departureDate': old_stage['departureDate'], 'label': old_stage['label'],
             'required': old_stage['required'], 'extensions': {'transportIntents': old_stage['transportIntents']}}
    source = {'extensions': {'manualEdits': {'confirmedCities': [{'id': 'city_phuket', 'name': 'Пхукет'}],
              'confirmedStages': [{'cityId': 'city_phuket', 'stage': stage, 'from': {'id': 'city_samara', 'name': 'Самара'}, 'to': {'id': 'city_phuket', 'name': 'Пхукет'}}]}}}
    result = apply_manual_draft_edits(incoming, source, previous)
    assert [node['id'] for node in result['nodes']] == ['city_samara', 'city_phuket']
    assert [item['id'] for item in result['stages']] == [old_stage['id']]
    assert validate_travel_draft_semantics(result, previous_draft=previous) == []


def test_repeated_visit_survives_deletion_before_model_enrichment():
    draft = make_valid_draft()
    second_visit = {**draft['nodes'][1], 'id': 'second_phuket'}
    draft['nodes'].append(second_visit)
    draft['stages'].append({
        **draft['stages'][0], 'id': 'stage_second_phuket', 'toCityNodeId': 'second_phuket',
        'transportIntents': [make_transport_intent('intent_second_phuket')],
    })
    prior = deepcopy(draft)
    prior['nodes'] = [prior['nodes'][0], second_visit]
    prior['stages'] = [prior['stages'][-1]]
    source = {'extensions': {'manualEdits': {'deletedCities': [
        {'id': 'city_phuket', 'name': 'Пхукет', 'country': 'Таиланд', 'byIdOnly': True},
    ]}}}

    for previous in [prior, None]:
        result = apply_manual_draft_edits(draft, source, previous)
        assert [node['id'] for node in result['nodes']] == ['city_samara', 'second_phuket']
        assert [stage['id'] for stage in result['stages']] == ['stage_second_phuket']
