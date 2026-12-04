-- Archiving a school used to disable every linked user account. Accounts are global identities and must stay active;
-- only the school links are ended. Repair data written by the earlier behaviour:
--   1. re-enable accounts that were disabled only because their school was archived (flagged archived_by_school);
--   2. drop administrator memberships of archived schools so those administrators become ordinary unassigned
--      administrators who can be assigned again through the existing assignment flow.
-- Teacher memberships, student enrollments, parent registrations and school history are left untouched.
UPDATE user_accounts
SET is_active = TRUE,
    archived_by_school = FALSE,
    credential_version = credential_version + 1
WHERE archived_by_school = TRUE;

DELETE FROM school_memberships sm
USING user_accounts ua, schools s
WHERE sm.user_account_id = ua.id
  AND sm.school_id = s.id
  AND s.is_active = FALSE
  AND ua.role IN ('SCHOOL_ADMIN', 'SCHOOL_VICE_ADMIN');
