# ClassBridge — Data Model

**Document status:** Active
**Document language:** English

This document translates the agreed project scope into an initial domain model. It describes concepts and relationships, not final database column definitions.

## 1. Core entities

### School

Represents one school using ClassBridge.

- A school owns its school administrators, teachers, classes, and students.
- An active school has one or more administrator accounts assigned through school memberships. Archiving the school removes those memberships but preserves the administrator accounts and profiles.
- School-owned data must always be isolated from other schools.
- Archiving a school deactivates that school's classrooms, teaching assignments, student enrollments, parent-school registrations, announcements, and conversations, but does not deactivate or delete login accounts or global identity/profile records. Active school administrator and vice-administrator memberships are deleted so those accounts become unassigned. Teacher memberships, student enrollments, parent registrations, and teaching assignments remain as inactive school-specific relationships. Parent accounts are global identities and remain active. Restoring a school reactivates the school and the classrooms, announcements, and conversations that the archive operation deactivated. It does not recreate administrator memberships or reactivate teacher memberships, student enrollments, parent registrations, or teaching assignments; those relationships must be restored or re-established through their normal workflows. Archive markers are cleared so records can be managed individually after restoration.

### UserAccount

Represents login credentials and shared identity information.

- Stores shared identity and account information, including the globally unique username, securely stored password hash, exactly one role, shared contact details, and account status.
- Each account has exactly one immutable `MemberIdentity` with a role-specific, randomly generated 12-digit `publicId` (for example, parent IDs begin with `300`, student IDs with `400`, and teacher IDs with `500`). A person who has two roles uses separate accounts and therefore separate IDs. IDs are lookup keys, not credentials.
- Email and phone remain optional; `emailVerified` records whether ownership of the current email address has been confirmed. `credentialVersion` is incremented on password changes and password recovery to invalidate previously issued JWTs.
- Passwords are never stored or logged in plain text in the database, project files, or any other persistent storage; only the one-way BCrypt hash is persisted.
- Whenever an authorized administrator creates a login-enabled account, the system generates a cryptographically secure random initial password.
- The generated initial password is returned only once in the successful creation response to the administrator who created the account (the Superadmin for school administrator and vice-administrator accounts; the school administrator or vice-administrator for teacher, parent, and high-school student accounts). It cannot be retrieved after that response is lost; an authorized password-reset flow is required for recovery.
- Every newly created non-Superadmin account must change its generated initial password before using the rest of the application. Any password reset for a non-Superadmin account, including administrator-assisted and self-service recovery, also requires another password change before navigation; the requirement is stored on the account and enforced by the API as well as the interface. Superadmin accounts are excluded.
- Users may change their password after signing in through an authenticated account flow.
- Password changes verify the current password and store only a new BCrypt hash. New passwords must contain 8–20 characters and fit BCrypt's 72-byte UTF-8 maximum; successful changes increment `credentialVersion` and immediately revoke existing JWTs.
- Email and phone number remain optional account contact fields. A contact method can be used for self-service password recovery only after ownership has been verified.
- Self-service password recovery uses a cryptographically secure, single-use six-digit code that expires after 30 minutes. Only a BCrypt hash of the code is stored; requests are rate-limited, each code allows at most five confirmation attempts, and request responses do not reveal whether an account exists.
- Email is the first supported recovery channel and requires a verified address. SMS recovery may be added later. Accounts without a verified recovery channel use an authorized administrator-assisted reset flow.
- A successful password reset or authenticated password change invalidates previously issued access tokens by incrementing `credentialVersion`.
- An authenticated user can read their own safe profile, including role-bound first and last name fields, through `GET /api/auth/user`. Users can update their own phone number through `PUT /api/auth/phone`; email changes remain on the verification-controlled flow.
- Self-service profile operations cannot change first name, last name, username, role, or school relationships. School administrators and vice-administrators can correct active student profile fields within their own school; archived student profiles cannot be edited.
- If self-service recovery is unavailable, a Superadmin can reset a school administrator or vice-administrator account. A school administrator or vice-administrator can reset eligible teacher, active student, or parent accounts connected to or registered with their own school. The generated temporary password is returned once to that administrator. A parent account is shared across schools, so resetting it changes sign-in credentials for the whole family account.
- A single account cannot combine roles. If one person needs both teacher and parent access, they use two separate accounts with separate usernames and credentials.
- Role-specific information belongs in the corresponding profile or relationship records rather than being duplicated in `UserAccount`. Examples include staff member names in `StaffProfile`, a student's school number and class assignment in `StudentProfile`, and parent-to-student links.
- Roles: `SUPERADMIN`, `SCHOOL_ADMIN`, `SCHOOL_VICE_ADMIN`, `TEACHER`, `PARENT`, and `STUDENT`.
- Superadmin accounts are platform-wide.
- A parent account may be registered in multiple school directories and linked to students across multiple schools. Registration is directory metadata; it does not grant access to student data. A student may have at most one linked parent account in the first version.
- Every high-school student receives a student login account (`UserAccount` with `STUDENT` role) upon enrollment. Primary- and middle-school students do not have login accounts or credentials.

### AccountRecoveryToken

Represents a one-time challenge for email verification or password recovery.

- References one `UserAccount` and has purpose `EMAIL_VERIFICATION` or `PASSWORD_RESET`.
- Stores only the BCrypt hash of the six-digit verification or recovery code, its expiration, failed-attempt count, and optional use timestamp; the raw code is delivered only to the account's email address.
- Codes expire after 30 minutes, can be used once, allow at most five confirmation attempts, and previous outstanding codes for the same purpose are invalidated when a new code is issued.

### SchoolMembership

Represents the explicit association of a user account with a specific school.

- School administrators and vice-administrators have one school membership. Teachers may have retained inactive historical memberships, but at most one active school membership at a time. A transfer reuses or creates the destination school's membership and preserves the same account and credentials.
- The teacher's subject/branch is stored on the school membership because it can differ by school.
- Superadmins do not have a school membership.
- Parents do not have a direct school membership; they access students across multiple schools through parent-to-student links.

### StaffProfile

Represents profile information for school staff members.

- Has a one-to-one relationship with `UserAccount`.
- Stores the staff member's required `firstName` and `lastName`.
- Teacher branch is school-specific and stored on `SchoolMembership`.
- Applies to `SCHOOL_ADMIN`, `SCHOOL_VICE_ADMIN`, and `TEACHER` accounts.
- School administrators and vice-administrators can list, create, update teacher names and branch, archive, and restore teacher accounts in their own school. Teacher profile edits do not change the login username, contact details, or school membership.
- A teacher with homeroom classrooms cannot be archived until each classroom is assigned to another active teacher or left unassigned. Archived teachers cannot be assigned as homeroom teachers.
- Archiving a teacher disables the account and advances its credential version. A teacher cannot be archived while assigned as a classroom's homeroom teacher; the classroom must first be reassigned to another active teacher or left unassigned. Restoring an archived teacher re-enables the account and advances its credential version.
- Teacher creation and administrator-assisted teacher password resets return a generated temporary password once and require the teacher to change it before entering the workspace. The password itself is never stored or logged.
- The existing `SchoolMembership` remains responsible for linking each school staff account to exactly one school; do not duplicate the school relationship in `StaffProfile`.
- Shared contact details such as email and phone number remain in `UserAccount`; do not duplicate them in `StaffProfile`.
- `SUPERADMIN`, `PARENT`, and `STUDENT` accounts do not use `StaffProfile`.
- Preserves the rule that each account has exactly one role.
- School staff accounts—including teachers—use `StaffProfile` for staff identity details; a separate `TeacherProfile` entity is not used.

### ParentProfile

Represents profile information for parents and guardians.

- Has a one-to-one relationship with `UserAccount` where `role = PARENT`.
- Stores the parent's required `firstName` and `lastName`.
- Shared contact details such as email and phone number remain in `UserAccount`; do not duplicate them in `ParentProfile`.
- A parent account has no direct `SchoolMembership`. Access to student data is derived exclusively through linked student profiles. A separate school registration record may include the account in that school's parent directory and allow the school to link it during enrollment; registration alone grants no access to student data.
- A parent account may be linked to multiple students across multiple schools. A student may have at most one linked parent account in the first version.
- **Enrollment workflow:** When enrolling a student, school staff can select a parent already registered in the school's directory, look up and register an existing parent account by its immutable ClassBridge ID, or create a new parent account, then link the student profile to it. The same parent account can be registered and linked to children at different schools. An authorized school administrator or vice-administrator creates any new parent `UserAccount` and `ParentProfile` before linking the student. A lookup or directory registration alone does not grant access to student records.
  - Newly created parent accounts follow the standard initial-password policy: the system generates a cryptographically secure password, stores only the BCrypt hash, and returns the plain-text password once to the creating administrator (never logged or persisted). Parents must replace this temporary password before navigating the workspace.
  - When a parent already has a ClassBridge account, the school looks it up by immutable parent public ID and registers that existing profile in its local directory. The same parent identity can be registered at more than one school. The local registration alone grants no student access; the parent must still be linked to a student in that school.

### ParentSchoolRegistration

Represents that a school administrator registered a shared parent account in a school's directory. It records the school, parent profile, creating administrator, timestamp, and active state. The same parent profile can be registered at multiple schools. A parent can access a school’s child records only when both the local registration and student-to-parent link are active. Archiving the registration removes access in that school only; the account and other schools' registrations remain active. A school archive deactivates this school's registration but does not deactivate the parent account. Restoring the school does not reactivate the registration; school staff must restore or register the relationship through the normal workflow.

### MemberIdentity and StudentIdentity

- `MemberIdentity` stores the immutable, role-scoped public ID used for account lookup. IDs are generated randomly by the system and cannot be edited by users or administrators.
- `StudentIdentity` stores a student's shared name and student ID independently of a login account. This allows primary- and middle-school students to have an ID without credentials and lets the same identity have an archived enrollment in one school and a current enrollment in another.
- A high-school login account, when present, is attached to the same student identity. A student who later moves to another high school keeps the same username, password, and account.

### StudentProfile

Represents an enrolled student at a specific school.

- Every enrolled student has a `StudentProfile`, including primary-, middle-, and high-school students.
- A `StudentProfile` is not itself a login account.
- **Data minimization:** Stores only the student's `StudentIdentity`, school-specific `schoolNumber`, `school`, current `classroom`, parent association (required for primary/middle school, optional for high school), and active/inactive enrollment status (`active`). Date of birth, home address, and national identity number are not collected in the first version.
- High-school student email and phone are optional fields on the linked `UserAccount`. They are returned in the school administrator's student detail response and omitted from roster-list responses.
- The student's current grade level is derived from the assigned classroom's `gradeLevel`; it is not duplicated in `StudentProfile`.
- `schoolNumber` is modeled as text up to 50 characters to preserve leading zeros, and is unique within a school (enforced by a composite unique constraint on `(school_id, school_number)`).
- Student profiles are retained as inactive/archived records when a student leaves a school. A new school enrollment creates a separate `StudentProfile` under the same `StudentIdentity`, found using the student's public ID. Names are shared and corrected across the identity; school number and classroom remain local to each enrollment. Only one active enrollment is allowed at a time. Only the current classroom assignment is stored; class membership history, academic-year tracking, and automatic promotion remain out of scope.
- **Enrollment rules:**
  - School administrators and vice-administrators enroll students only for their own school, deriving the school from the administrator's membership. The assigned classroom must belong to that school and have a grade level valid for the school's level.
  - For primary- and middle-school students: student login accounts are prohibited; linking a valid, active parent account with an existing `ParentProfile` is required. The parent account may already be linked to children at other schools.
  - For high-school students with no existing login: create a `STUDENT` account with a globally unique username, optional email and phone, and a one-time initial password. If the transferred student already has a login, retain its username and password and reactivate the account after the previous school archives the enrollment. The account must change a newly issued temporary password before using the workspace; linking an existing parent account is optional.
  - The student profile and (for high-school students) student login account are created atomically in a single transaction.
- **Student login and parent association rules:**
  - **Primary- and middle-school students:** Primary- and middle-school `StudentProfile` records have no linked student `UserAccount` and no login credentials. Their parent association is required.
  - **High-school students:** Every high-school `StudentProfile` has exactly one linked `UserAccount` with the `STUDENT` role, created upon enrollment. The school creates the username and the system generates an initial password under the existing one-time credential policy. Linking a parent account to a high-school student's profile is optional and configured only upon parent request; the student still uses their own login account.
- **Leaving, updating, or archiving student profiles:**
  - School administrators and vice-administrators can update an active student's `schoolNumber`, `firstName`, `lastName`, and current `classroom` within their school. The classroom must belong to the school and have a grade level valid for the school level. The school number must be unique within the school (the profile may keep its own current number). Editing archived student profiles is prohibited.
  - Archiving a student profile is a soft archive setting `active = false` (idempotent). In the same transaction, any linked high-school student login account is deactivated (`isActive = false`) so it can no longer authenticate. The linked parent account is not deactivated or modified. All entity relationships (school, classroom, parent, and student account) are preserved.
  - A school administrator or vice-administrator can restore an archived profile in the same school. Restoration sets the profile and its linked student login account active again; the account's credential version is advanced so tokens issued before the archive cannot be reused. The existing password is retained, and the linked parent account is not modified.
  - Student profiles are retained as inactive/archived records when a student leaves a school rather than being permanently deleted.
  - If the student enrolls at a different school or school level, a new, separate `StudentProfile` is created for that school and linked to the existing parent account when applicable. The previous school's profile remains archived.
  - Academic-year tracking, automatic promotion/transfer processing, and class membership history remain out of scope.

### Classroom

Represents a class within one school.

- Belongs to one school.
- Has a grade level and a section name (for example, 9/A).
- The combination of school, grade level, and section name is unique.
- Academic-year tracking is not part of the first version.
- May have one designated homeroom/advisory teacher or remain unassigned.
- Contains multiple students.
- Can have multiple subject-teacher assignments.

### TeachingAssignment

Associates a teacher with a class they teach.

- A teacher can have assignments to multiple classes.
- A class can have multiple teachers.
- The homeroom/advisory teacher relationship is separate from subject teaching assignments.
- A homeroom teacher may also have a teaching assignment for the same class.

### Announcement

Represents a school announcement authored by a teacher or an authorized school administrator.

- Belongs to one school and has one author (`UserAccount`).
- Targets one or more classrooms through a target relationship (`announcement_classrooms`).
- School administrators and vice-administrators can target any classroom in their own school.
- Teachers can target any classroom in their own school; individual teaching assignments or homeroom responsibility are not required. The school boundary is enforced by resolving each target classroom within the author's school.
- Visible to school staff in the author's school, students in targeted active classrooms, and parents through an active linked child enrolled in a targeted classroom.
- Archived student profiles do not grant access to announcements.
- Supports file attachments (`announcement_attachments`) on existing announcements.
- Drafts, scheduling, and read receipts are not implemented.
- Does not track whether recipients have read it in the first version.

### AnnouncementAttachment

Represents metadata for a file attached to an announcement.

- Belongs to exactly one `Announcement` via `announcement_id` with cascading delete.
- Stores metadata: `storage_key` (globally unique server-generated UUID), `display_filename` (sanitized original filename for display and download headers), `content_type` (canonical MIME type: `application/pdf`, `image/jpeg`, or `image/png`), `file_size` (in bytes), and `created_at`.
- File bytes are never stored in PostgreSQL; they reside on the local filesystem outside the repository in a configurable directory.
- Disk paths and storage keys are never exposed in API responses or through static web routes.
- Initial file limits: PDF, JPEG, and PNG files only; maximum size of 10 MB per file. File type is validated by file content signatures (magic bytes) as well as filename extensions and declared content types.
- Upload authorization: School administrators and vice-administrators may attach files to any announcement in their school; teachers may attach files only to their own announcements.
- Download authorization: Staff in the author's school, students in targeted active classrooms, and parents of active linked children in targeted classrooms. Archived student profiles do not grant access.

### DirectMessage

Represents one message inside a private `MessageConversation`.

- Stores the actual sender account, text body, sent time, and the message's read/unread state for its intended recipient. A message may have file attachments. It has no subject; conversation replies are represented as additional messages in the same conversation.
- A conversation stores its participants, school context where applicable, and optional selected `StudentProfile` context. It can contain multiple messages, and the same participants may have multiple distinct conversations.
- Parent messages remain authored by the parent account and are never sent as the student's account. The selected child supplies and validates school context.
- For primary/middle-school students, the linked parent is the actual account participant for staff-to-student-context conversations; the child profile is retained as context and the parent can reply in that conversation.
- For high-school students, student/staff conversations belong to the student and staff participants. A linked parent may read them through the selected child's view but cannot reply or otherwise participate; this read-only access does not change the student's unread status. A conversation started by the parent is separate, parent-authored, and not visible to the student.
- Staff may start student-context conversations only for active students in their own school, regardless of classroom teaching assignment. The normal account recipient is the high-school student or, for primary/middle school, the linked parent. Teachers may also contact other teachers in the same school and may contact a linked parent only with the matching student context.
- Superadmin support conversations retain the school context and are limited to Superadmin and that school's school administrators/vice-administrators. Teachers and school administrators/vice-administrators may also communicate within the same school.
- Messaging is asynchronous and in-app, has no real-time delivery, and sends no email or push notifications. Read/unread state is in-app. Permitted non-teacher senders can attach files to messages; teachers send text-only direct messages. Attachment access is checked against the current conversation and child context.

### DirectMessageAttachment

Represents a private file attached to one `DirectMessage`.

- Stores the message relationship and safe display metadata (`display_filename`, `content_type`, `file_size`, and `created_at`) alongside a server-generated storage key. File bytes stay outside the database.
- A message may have zero or more attachments. Deleting a message deletes its attachment metadata; storage cleanup is handled by the attachment storage lifecycle.
- Upload and download authorization is evaluated against the sender, current conversation access, school membership, and selected child context. Teacher accounts cannot upload message attachments in the first version.

## 2. Relationship overview

```text
School 1 ─── * SchoolMembership ─── 1 UserAccount (Admins, Teachers)
UserAccount (Admins, Teachers) 1 ─── 1 StaffProfile
School 1 ─── * Classroom
School 1 ─── * StudentProfile
Classroom 1 ─── * StudentProfile
High-school StudentProfile 1 ─── 1 Student UserAccount (STUDENT role)
Primary- / Middle-school StudentProfile (no student UserAccount)
StudentProfile * ─── 0..1 ParentProfile 1 ─── 1 UserAccount (PARENT role)
UserAccount (Teachers) * ─── * Classroom (through TeachingAssignment)
Classroom * ─── 0..1 HomeroomTeacher (active UserAccount with TEACHER role)
Announcement * ─── * Classroom
Announcement 1 ─── * AnnouncementAttachment
MessageConversation 1 ─── * DirectMessage
DirectMessage 1 ─── * DirectMessageAttachment
DirectMessage * ─── 1 Sender UserAccount
MessageConversation * ─── 2 permitted participants (account identities)
MessageConversation 0..1 ─── 1 School (school communication context)
MessageConversation 0..1 ─── 1 StudentProfile (selected child/student context)
```

Relationship rules for student profiles:
- Every high-school `StudentProfile` has exactly one linked `UserAccount` with the `STUDENT` role.
- Primary- and middle-school `StudentProfile` records have no linked student `UserAccount`.
- Parent association is required for primary- and middle-school `StudentProfile` records and optional for high-school `StudentProfile` records (at most one linked parent account per student in the first version).

## 3. Rules the data model must support

1. Every school-owned record can be traced to a school, directly or through a required parent entity.
2. School users can only access records belonging to their own school.
3. A parent can access only the student profiles explicitly linked to that parent account (at most one parent account per student in the first version; parent association is required for primary/middle school and optional for high school).
4. A parent can switch between linked children while retaining the parent's own account and profile.
5. Every high-school `StudentProfile` has exactly one linked `UserAccount` with the `STUDENT` role; primary- and middle-school `StudentProfile` records have no linked student `UserAccount`.
6. A teacher may target any classroom in their own school with an announcement, but never a classroom belonging to another school.
7. Direct-message sender/recipient rules must be validated on the server for every request.
8. A parent's message must preserve the parent as sender and record the selected child context.
9. Announcement read receipts are absent; direct messages support in-app read/unread state. A parent's read-only view of high-school student conversations does not change the student's unread state.

## 4. Modeling decision status

No open data-model decisions remain for the first version. Profile fields, school-level constraints, student login rules, and parent-linking rules are specified in the entity descriptions and constraints below.

## 5. School level, grade, and uniqueness constraints

- `School` has one `education_level`: `PRIMARY`, `MIDDLE`, or `HIGH_SCHOOL`.
- `Classroom.grade_level` is an integer from 1 to 12 and must fall within the school's level: 1–4 for primary, 5–8 for middle, and 9–12 for high school.
- A classroom has a grade level and a section name, and the combination of school, grade level, and section name is unique, enforced by a composite unique constraint on `(school_id, grade_level, section_name)`. Academic-year tracking is not part of the first version.
- Every high-school `StudentProfile` has exactly one linked `UserAccount` with the `STUDENT` role. Primary- and middle-school `StudentProfile` records have no linked student `UserAccount`.
- Parent linking is required for primary- and middle-school students; for high-school students, parent linking is optional and configured only upon parent request.
- `StudentProfile.school_number` is unique within a school, enforced by a composite unique constraint on `(school_id, school_number)`.
- `StudentProfile` adheres to data minimization: it does not store date of birth, home address, or national identity number; grade level is derived from the assigned classroom.
- Student profiles are retained as inactive/archived records when a student leaves a school, and any linked high-school student `UserAccount` is deactivated. A new school enrollment creates a separate `StudentProfile` under that school.
- Academic-year tracking, automatic promotion/transfer processing, and class membership history remain out of scope for the first version; student profiles store only their current class assignment.
- `UserAccount.username` is globally unique across the platform.
- A parent account is not assigned to a single school; access to each school is derived from linked student profiles.

**Confirmed decision:** Each `School` record represents exactly one school level. If a broader institution operates multiple levels, each level is represented as a separate school record (for example, Aktürk Primary School and Aktürk Middle School).

## 6. School identity and location

- Each `School` has a unique system-generated internal identifier.
- School names are not globally unique and must not have a unique constraint.
- Store province/city and district for school identification; address details may also be stored.
- School selection interfaces display the school name and location together. The internal ID remains the stable identifier used by the API and database.
- A user-managed school code is outside the first-version scope.
