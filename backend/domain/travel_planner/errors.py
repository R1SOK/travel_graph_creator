from __future__ import annotations


class TravelPlannerError(Exception):
    """Base class for expected travel planner failures."""

    code = "travel_planner_error"
    retryable = False


class PlannerConfigurationError(TravelPlannerError):
    code = "planner_configuration_error"


class GigaChatAuthError(TravelPlannerError):
    code = "gigachat_auth_error"


class GigaChatRateLimitError(TravelPlannerError):
    code = "gigachat_rate_limit"
    retryable = True


class GigaChatResponseError(TravelPlannerError):
    code = "gigachat_invalid_response"


class PlannerValidationError(TravelPlannerError):
    code = "llm_invalid_output"
