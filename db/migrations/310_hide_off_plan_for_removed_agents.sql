-- Hide live/pending off-plan developments whose owning source agent is already
-- removed or billing-suspended, recording each project's prior status in the
-- agent's removal_snapshot or billing_snapshot so one-click restore/reinstatement
-- brings them back to their exact previous status automatically.
-- Idempotent and contains zero PII.

DO $$
DECLARE
  v_rec RECORD;
  v_snap jsonb;
  v_existing jsonb;
  v_entry jsonb;
  v_already boolean;
BEGIN
  -- 1) Agents already removed (e.g. removed for non-payment)
  FOR v_rec IN
    SELECT d.id AS dev_id, d.status AS previous_status, a.id AS agent_id
      FROM off_plan_developments d
      JOIN agents a ON a.id = d.source_agent_id
     WHERE a.removed_at IS NOT NULL
       AND d.status IN ('published', 'pending_review', 'changes_requested')
     FOR UPDATE OF d, a
  LOOP
    UPDATE off_plan_developments
       SET status = 'archived',
           updated_at = NOW()
     WHERE id = v_rec.dev_id;

    SELECT removal_snapshot INTO v_snap FROM agents WHERE id = v_rec.agent_id;

    v_existing := CASE
      WHEN jsonb_typeof(v_snap->'off_plan_developments') = 'array'
        THEN v_snap->'off_plan_developments'
      ELSE '[]'::jsonb
    END;

    SELECT EXISTS (
      SELECT 1
        FROM jsonb_array_elements(v_existing) elem
       WHERE elem->>'id' = v_rec.dev_id::text
    ) INTO v_already;

    IF NOT v_already THEN
      v_entry := jsonb_build_object(
        'id', v_rec.dev_id::text,
        'previous_status', v_rec.previous_status
      );
      UPDATE agents
         SET removal_snapshot = COALESCE(removal_snapshot, '{}'::jsonb)
               || jsonb_build_object('off_plan_developments', v_existing || jsonb_build_array(v_entry)),
             updated_at = NOW()
       WHERE id = v_rec.agent_id;
    END IF;
  END LOOP;

  -- 2) Agents currently billing-suspended (not removed)
  FOR v_rec IN
    SELECT d.id AS dev_id, d.status AS previous_status, a.id AS agent_id
      FROM off_plan_developments d
      JOIN agents a ON a.id = d.source_agent_id
     WHERE a.removed_at IS NULL
       AND a.billing_suspended_at IS NOT NULL
       AND d.status IN ('published', 'pending_review', 'changes_requested')
     FOR UPDATE OF d, a
  LOOP
    UPDATE off_plan_developments
       SET status = 'archived',
           updated_at = NOW()
     WHERE id = v_rec.dev_id;

    SELECT billing_snapshot INTO v_snap FROM agents WHERE id = v_rec.agent_id;

    v_existing := CASE
      WHEN jsonb_typeof(v_snap->'off_plan_developments') = 'array'
        THEN v_snap->'off_plan_developments'
      ELSE '[]'::jsonb
    END;

    SELECT EXISTS (
      SELECT 1
        FROM jsonb_array_elements(v_existing) elem
       WHERE elem->>'id' = v_rec.dev_id::text
    ) INTO v_already;

    IF NOT v_already THEN
      v_entry := jsonb_build_object(
        'id', v_rec.dev_id::text,
        'previous_status', v_rec.previous_status
      );
      UPDATE agents
         SET billing_snapshot = COALESCE(billing_snapshot, '{}'::jsonb)
               || jsonb_build_object('off_plan_developments', v_existing || jsonb_build_array(v_entry)),
             updated_at = NOW()
       WHERE id = v_rec.agent_id;
    END IF;
  END LOOP;
END $$;
