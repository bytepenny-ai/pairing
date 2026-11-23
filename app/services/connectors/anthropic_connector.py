"""Anthropic: the Claude models (calls: anthropic_client, through the official anthropic SDK)."""

from app.services.connectors.base import ConnectorConfigField, ConnectorDefinition

ANTHROPIC_CONNECTOR = ConnectorDefinition(
    id="anthropic",
    engine_name="anthropic",
    display_name="Anthropic Claude",
    description=(
        "Anthropic's Claude models (Opus, Sonnet, Haiku), billed per use to your Anthropic account. "
        "Chat only: no embedding models, so the knowledge base can't be used while Anthropic is the active engine. "
        "Text and MCP tools; no images yet."
    ),
    config_fields=(
        ConnectorConfigField(
            name="api_key",
            label="API key",
            field_type="password",
            secret=True,
            help_text="Create one in the Anthropic Console (platform.claude.com > API keys). It starts with sk-ant-.",
        ),
    ),
)
