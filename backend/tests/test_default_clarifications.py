from types import SimpleNamespace

from services.travel_planner.workflow import _normalize_defaults_reply


def test_default_origin_does_not_get_asked_again_in_a_combined_question():
    draft = {'nodes': [{'name': 'Москва', 'role': 'origin'}, {'name': 'Казань', 'role': 'destination'}], 'travellers': {'adults': 1, 'children': 0, 'infants': 0}}
    history = [SimpleNamespace(role='user', content='Хочу в Казань на три дня')]
    answer = _normalize_defaults_reply('Принято. Уточните, откуда вы выезжаете и есть ли предпочтительные даты?', draft, None, history)
    assert 'откуда' not in answer.lower()
    assert 'Москва' in answer and '1 путешественник' in answer
    assert '[ВОПРОС] Какие даты' in answer
    assert 'Какое направление' not in answer


def test_explicit_different_origin_is_preserved():
    draft = {'nodes': [{'name': 'Самара', 'role': 'origin'}], 'travellers': {'adults': 2}}
    history = [SimpleNamespace(role='user', content='Из Самары в Казань на двоих')]
    answer = _normalize_defaults_reply('Уточните даты поездки?', draft, None, history)
    assert answer == 'Уточните даты поездки?'
    assert 'Москва' not in answer


def test_empty_draft_mentions_defaults_without_creating_a_route():
    draft = {'nodes': [], 'travellers': {'adults': 1, 'children': 0, 'infants': 0}}
    history = [SimpleNamespace(role='user', content='Хочу к морю')]
    answer = _normalize_defaults_reply('[ВОПРОС] Откуда вы выезжаете?\n[ВОПРОС] Какие даты поездки?', draft, None, history)
    assert 'Москва' in answer and '1 путешественник' in answer
    assert 'откуда' not in answer.lower()
    assert 'Какие даты поездки?' in answer
    assert draft['nodes'] == []


def test_default_origin_is_not_requested_again_in_later_empty_draft():
    draft = {'nodes': [], 'travellers': {'adults': 1, 'children': 0, 'infants': 0}}
    history = [SimpleNamespace(role='user', content='Хочу к морю'), SimpleNamespace(role='user', content='Подойдёт любой город')]
    answer = _normalize_defaults_reply('Уточните, откуда вы выезжаете и когда планируете поездку?', draft, draft, history)
    assert 'откуда' not in answer.lower()
    assert 'даты' in answer.lower()
