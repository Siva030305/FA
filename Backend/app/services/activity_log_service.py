import logging

logger = logging.getLogger("activity_log")


def log_activity(client, actor: dict, action: str, description: str,
                 entity_type: str = None, entity_id: str = None, metadata: dict = None):
    """
    Record an auditable action in activity_logs.
    Never raises — a failed log must not break the operation it describes.
    """
    try:
        client.table("activity_logs").insert({
            "actor_id": actor.get("id") if actor else None,
            "actor_name": actor.get("full_name") if actor else "System",
            "actor_role": actor.get("role") if actor else "system",
            "action": action,
            "entity_type": entity_type,
            "entity_id": str(entity_id) if entity_id else None,
            "description": description,
            "metadata": metadata or {},
        }).execute()
    except Exception as e:
        logger.warning(f"Failed to write activity log ({action}): {e}")
