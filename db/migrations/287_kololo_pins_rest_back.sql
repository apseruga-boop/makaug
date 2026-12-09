-- 287: the rest of the Kololo pins go back (Arthur, 9 Dec 2026).
--
-- Migration 285 moved 120 Kololo listings off Ntinda's centre (0.356, 32.612)
-- onto Kololo hill (0.33, 32.595). Arthur asked for every one that is not live
-- to go back, and for the live ones to stay. Migration 286 put back 63: the
-- rejected, hidden and deleted ones. 20 more were left on Kololo hill because
-- they are marked approved, although the site does not show them (they are in
-- no list in King either).
--
-- So this puts back everything 285 moved that is still on Kololo hill, except
-- the 37 listings that were live on the site when Arthur decided (9 Dec 2026,
-- read from the public listing of Kololo), listed below. Same as 286: the old
-- pin from migration_285_kololo_map_pins_backup, the map_pin_corrected_* notes
-- removed, the backup row marked rolled back, and a listing somebody has moved
-- since left where it is.
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '30s';

DO $kololo_rest$
DECLARE
  v_restored int := 0;
  v_at timestamptz := clock_timestamp();
  v_live uuid[] := ARRAY[
    '125a5e7c-59f5-4adc-b885-260f247e0447', '17f4bcf5-c19e-4819-82b2-f0175f9121d0', '1947d38b-147a-47f8-ae99-a9bf60eef586',
    '19f39777-4b2a-46b9-98c5-6d1f0712d044', '20650d0a-b3f5-465b-b010-94ff26c778b6', '2d72c66c-6e5b-4577-a75f-4094599fa9c5',
    '3787896a-4dc0-4bfe-bf3a-f18d5bd2ad46', '429e63a1-6a5a-4e66-b13d-d0c29a5592a4', '43aaaa58-a2c4-4d0b-a522-fd2530d0e1a0',
    '47a0a448-00a3-4941-8c15-180991e34d1a', '4fc8ffef-7577-4947-a6ea-d7546a2fc24e', '5383ae5f-823d-47d5-ae23-f40b77e63f77',
    '5503b672-3eb0-459d-bba2-e150104c3975', '6396ba84-f260-47f5-a0bd-22086ddbbbf3', '6d8307e0-641d-4e16-8a5f-1221973c61a0',
    '6f361859-b454-48e1-8951-15618c937ae5', '73bb1722-9a7d-47bd-839a-61c2bacd3ad4', '7505789c-a35f-4b28-a63b-19256b85a704',
    '774bfe8b-3622-4de0-86f1-7d4894d28f7d', '7b7ce5e0-afac-4590-a678-fee314f2afe1', '7d5c503a-24e3-4cfc-af94-bf6964da03bd',
    '8801e2e4-6f37-4291-8e43-d8e105c50231', '8aa49a2f-fa29-4594-807d-f05e947d354d', '8c232423-e259-4bf2-b03e-e85f05d890a4',
    '950e10f7-fc22-4ef6-9b88-d39dc825d2cb', '97604336-e8b8-4fff-8287-8e66f4d30596', '9f85ccf7-331d-4daa-b074-be4ce3d8edb7',
    'b1dc59e3-d7e4-4260-821d-646968850b2c', 'c1076043-afd5-4322-bd8e-fd21b3c68e20', 'c908c3dc-113b-440d-a554-f617839154e4',
    'd0968f1e-a9f2-4ae3-b07d-1be25821f88f', 'd3f3261c-10ee-478f-8494-aa75b77498be', 'dd84e6a2-ea6c-46bd-8b65-d8e262b5a443',
    'deca589c-e72a-4825-b920-becf0b81f075', 'df8f520e-3775-4c3e-ba22-f229077d4eb1', 'e9630fe5-7729-4c8f-9217-f4d3585bbf2d',
    'f5bf91e2-dba7-4331-9ff2-cd6331726411'
  ]::uuid[];
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'kololo_pins_rest_back_287 skipped country_not_ug';
    RETURN;
  END IF;
  IF to_regclass('migration_285_kololo_map_pins_backup') IS NULL THEN
    RAISE NOTICE 'kololo_pins_rest_back_287 skipped no_backup_table';
    RETURN;
  END IF;

  WITH back AS (
    UPDATE properties p
       SET latitude = b.old_latitude,
           longitude = b.old_longitude,
           extra_fields = COALESCE(p.extra_fields, '{}'::jsonb)
             - 'map_pin_corrected_from' - 'map_pin_corrected_reason' - 'map_pin_corrected_at',
           updated_at = v_at
      FROM migration_285_kololo_map_pins_backup b
     WHERE b.property_id = p.id
       AND b.rolled_back_at IS NULL
       AND NOT (p.id = ANY(v_live))
       AND ROUND(p.latitude::numeric, 3) = 0.33
       AND ROUND(p.longitude::numeric, 3) = 32.595
    RETURNING p.id
  )
  UPDATE migration_285_kololo_map_pins_backup b
     SET rolled_back_at = v_at
    FROM back
   WHERE b.property_id = back.id;

  GET DIAGNOSTICS v_restored = ROW_COUNT;
  RAISE NOTICE 'kololo_pins_rest_back_287 restored %', v_restored;
END
$kololo_rest$;
