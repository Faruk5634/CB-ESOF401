# ClassBridge — Project Scope

**Document status:** Active
**Document language:** English  
**Product type:** Multi-tenant school communication and announcement platform

## 1. Project purpose

ClassBridge helps schools communicate announcements to the right students and families in one place. It reduces the chance that parents miss important school information because it is spread across multiple messaging groups. The platform supports multiple schools, with each school managing its own users, classes, and communication.

## 2. Product boundaries

The platform focuses on school administration, class-based announcements, and direct communication between permitted users. It is not intended to be a full school information system. Grading, attendance tracking, exams, and timetables are outside the initial scope.

The platform carries forward the existing project's main capabilities: school and account administration, class management, role-specific dashboards, announcements, announcement attachments, direct messages, and profile updates. A classroom has a grade level and a section name (for example, 9/A); the combination of school, grade level, and section name is unique. Academic-year tracking is not part of the first version. System audit logs are deferred.

## 3. Roles and responsibilities

### 3.1 Superadmin

- Manages schools across the platform.
- Creates school administrator and vice-administrator accounts and assigns them to a school.
- Can archive and restore a school. Archiving makes the school unavailable and deactivates its classrooms, teaching assignments, student enrollments, parent-school registrations, announcements, and conversations. It does not deactivate or delete login accounts or global identity/profile records. School administrator and vice-administrator memberships are removed; teacher memberships, student enrollments, parent registrations, and teaching assignments remain as inactive school-specific relationships. Parent accounts are platform-wide identities and remain active. Restoring a school reactivates the school, classrooms, announcements, and conversations that the school archive operation deactivated; it does not recreate administrator memberships or reactivate teacher memberships, student enrollments, parent registrations, or teaching assignments. Those relationships must be established or restored through their normal school workflows.
- Communicates with school administrators about platform or system issues.

### 3.2 School administrator and vice-administrator

- Manages users, classes, and announcements for their own school.
- Creates teacher, student, and parent accounts for their school.
- Lists and updates teacher names and branches for their own school, resets teacher passwords, and archives or restores teacher accounts. Homeroom assignments must be moved to another active teacher or left unassigned before a teacher account can be archived.
- Maintains the school's parent directory: creates parent accounts when needed, links existing parent accounts to students, corrects parent names, resets passwords for parents with an active linked student in that school, and restores archived accounts. A single parent account can be linked to children across multiple schools. Contact details remain parent-managed.
- Communicates with the Superadmin about platform or system issues.
- Can communicate with teachers and vice-administrators in the same school, and with active students or their linked parents through the selected student's context.

### 3.3 Teacher

- Can be assigned to teach multiple classes.
- Can be designated as the homeroom/advisory teacher of a class. A class can also remain unassigned until a teacher is assigned.
- Creates announcements for one or more classes they teach.
- Can search for and message any active student in their own school by student name or school number, regardless of classroom teaching assignments.
- Can communicate with school administrators, vice-administrators, and other teachers in the same school.
- Can contact an active student's linked parent through that student's selected message context. The parent account is the actual recipient for primary- and middle-school students; the selected student profile remains the conversation context.

### 3.4 Student

- Every high-school student receives a student login account upon enrollment.
- Primary- and middle-school students do not sign in; their parent accesses the student's information through the parent's account.
- Can view announcements and start or reply to conversations with teachers, school administrators, and vice-administrators in their own school.
- Cannot message other students or parents.
- When an administrator archives an individual high-school student's enrollment, the linked student login account is deactivated. Archiving an entire school is different: it ends the school's relationships but leaves user accounts active.

### 3.5 Parent

- Signs in with one parent account and can access active linked children across one or more schools. Selecting a child establishes that child's school context for announcements and messages.
- Parent accounts have no direct school membership; access to a school is derived exclusively through linked student profiles.
- When enrolling a student, school staff can select a parent already registered in that school's directory, look up and register an existing parent account by its immutable ClassBridge ID, or create a new parent account. The server verifies the account is active and has the `PARENT` role, then links its existing profile without creating duplicate credentials. A separate parent-school directory registration is recorded for each school.
- Newly created parent accounts receive a securely generated initial password under the one-time credential policy.
- A student may be linked to at most one parent account in the first version. Parent linking is required for primary- and middle-school students, and optional for high-school students (configured only upon parent request).
- Can select a child to enter that child's view, return to the parent's own profile, or switch to another linked child without signing out.
- Can update the parent's own profile independently of the selected child's view.
- Can access a high-school student's information (if linked) as well as younger students' information.
- Selects a child before opening that child's message area. The parent can start or reply to conversations with teachers, school administrators, and vice-administrators at that child's school.
- Parent messages are sent by the parent's account and clearly identify that the sender is a parent. The selected child is recorded as the context; the parent never impersonates the student.
- For primary- and middle-school students, the parent can read and reply to staff-started conversations in the child's message area.
- For high-school students, the parent can read the student's and staff's existing conversations but cannot reply to or otherwise participate in them. The parent's read-only view does not clear the student's unread status. The parent may start a separate conversation from the child's view; it is labeled as parent-authored and is not visible to or actionable by the student.
- Cannot message other parents or students.

## 4. Direct-message permissions

| Sender | Permitted recipients |
|---|---|
| Teacher | Any active student and their linked parent through that student context, plus teachers and school administrators or vice-administrators in the teacher's school |
| High-school student | Teachers and school administrators or vice-administrators in the student's school |
| Parent | Teachers and school administrators or vice-administrators at the selected child's school |
| School administrator or vice-administrator | Superadmin for platform/system support; teachers in the same school; active students or their linked parents through the matching student context |
| Superadmin | School administrators and vice-administrators, for platform or system issues |

Messaging is asynchronous and in-app, not real email or live chat. A conversation has no subject; replies remain in that conversation, and the same participants may start another separate conversation. Messages are loaded when the user opens or refreshes the inbox. The first version has in-app read/unread status only, with no email or push notifications. Direct messages can include file attachments for permitted non-teacher senders; teachers send text-only direct messages. Attachment downloads remain authorized against the conversation and selected child context.

Recipient search and message submission must both enforce these rules. Staff search active students and their linked parents only within their own school, and may message either account only with the matching active student context. For high-school students, the student account is the normal staff recipient; an explicitly linked parent may also be contacted in that student's context. Students can message only teachers and school administrators/vice-administrators in their own school. Parents select an active linked child before messaging teachers and school administrators/vice-administrators in that child's school. A linked parent may read high-school student/staff conversations without participating or clearing the student's unread status; parent-authored conversations are separate and hidden from the student. Messages between students, between parents, and between students and parents are not permitted. School administrators and vice-administrators have equal messaging permissions in the first version. Cross-school messaging is never allowed except Superadmin support conversations with the relevant school administrators.

## 5. Announcements

- Announcement categories are general notices, homework notices, exam announcements, exam results, and school events. Homework is communicated as an announcement; it is not tracked as an assignment.
- School administrators and vice-administrators can create announcements targeting classrooms in their own school.
- Teachers can target one or multiple classrooms within their own school. Individual teaching assignments or homeroom responsibility are not required. The backend must reject classrooms belonging to another school.
- Announcements are visible to school staff in the author's school, and to students and parents associated with the targeted active class or classes.
- Archived student profiles do not grant access to announcements.
- Announcement read receipts, drafts, and scheduling are not included.
- File attachments are supported for existing announcements:
  - Supported file types are limited to PDF, JPEG, and PNG.
  - File size is limited to at most 10 MB per file.
  - Validation requires matching file content signatures (magic bytes) as well as filenames and MIME content types.
  - Original filenames are sanitized for display, and unique server-generated UUID storage keys are used for disk storage.
  - File bytes are stored on the local filesystem outside the repository in a configurable directory (`${user.home}/.classbridge/attachments` by default, overridable with `CLASSBRIDGE_ATTACHMENT_STORAGE_DIR`); PostgreSQL stores only attachment metadata. Physical storage paths and storage keys are never exposed in API responses or static URLs.
  - School administrators and vice-administrators can attach files to any announcement in their school; teachers can attach files only to their own announcements.
  - Authorized downloads are available to school staff in the announcement's school, students in targeted active classrooms, and parents of active linked children in targeted classrooms. Archived profiles do not grant access.

## 6. Accounts and profiles

- There is no public self-registration in the normal user flow.
- The Superadmin creates school administrator and vice-administrator accounts; school administrators and vice-administrators create or register existing teacher and parent accounts, and enroll students. Primary- and middle-school students do not have login accounts.
- Every account has a separate immutable, randomly generated 12-digit ClassBridge ID with a role-specific prefix. A person with multiple roles receives a separate ID for each role. The ID identifies an account but does not authenticate the user.
- School staff can register an existing parent account into their school's parent directory by the parent's ClassBridge ID, or create a new parent account. A parent ID can be registered at multiple schools. Registration is school-local and does not itself grant access to student data; an active local registration and a student link are both required.
- Every high-school student receives a `UserAccount` with the `STUDENT` role upon enrollment. Primary- and middle-school students have no login credentials; their parent link is required. Linking a parent account to a high-school student's profile is optional and configured only upon parent request.
- Whenever an authorized administrator creates a login-enabled account, the system generates a cryptographically secure random initial password.
- That initial password is returned exactly once in the successful account-creation response to the administrator who created the account (the Superadmin for school administrator and vice-administrator accounts; the school administrator or vice-administrator for teacher, parent, and high-school student accounts).
- The plain-text password is never logged or stored in the database, project files, or any other persistent storage; only the BCrypt hash is stored.
- A generated initial password cannot be retrieved after the creation response is lost; an authorized password-reset flow will be needed for recovery.
- Every newly created non-`SUPERADMIN` account (school administrator, vice-administrator, teacher, student, or parent) must replace its generated initial password before entering the workspace. After any password reset, including administrator-assisted and self-service recovery, every non-`SUPERADMIN` user must change the reset password before continuing. `SUPERADMIN` accounts are excluded.
- Users may change their password after signing in through an authenticated account flow.
- Authenticated password changes require the current password; the new password must contain 8–20 characters and fit BCrypt's 72-byte UTF-8 limit. A successful change invalidates already-issued JWTs immediately.
- Email and phone number remain optional. The first self-service recovery channel is a verified email address; SMS may be added later. Users without a verified email use an authorized administrator-assisted reset.
- Signed-in users can add or change their email address; a changed address must be verified again before it can be used for recovery.
- Email verification and password recovery use generic responses where account existence must remain private, single-use six-digit codes that expire after 30 minutes, and rate limits. Codes are stored as BCrypt hashes and each code allows at most five confirmation attempts. A successful reset invalidates previously issued access tokens.
- Authorized fallback: `SUPERADMIN` can reset active `SCHOOL_ADMIN` and `SCHOOL_VICE_ADMIN` accounts; a school administrator or vice-administrator can reset eligible active teacher, student, or parent accounts associated with their own school. The API returns a cryptographically generated temporary password once to the authorized administrator. Every reset non-`SUPERADMIN` account must change it before continuing. Resetting a shared parent account changes that parent's credentials across all linked schools.
- Signed-in users can view their own profile through `GET /api/auth/user` and update their own nonblank phone number through `PUT /api/auth/phone`. Email is changed only through `PUT /api/auth/email` and must be verified again before recovery can use it.
- Users cannot change their own first name, last name, username, role, or school association. Names are set during account/profile creation. School administrators and vice-administrators may correct active student details and teacher names and branches within their school; archived records remain read-only.
- School administrators and vice-administrators may correct the name on a parent account registered with their school. This changes the shared parent profile everywhere that account is used; parent contact details remain editable only by the parent.
- The self-profile response contains only the authenticated account's own identity and contact fields; it never exposes password hashes, recovery codes, or credential-version data.
- School staff members (school administrators, vice-administrators, and teachers) have a staff profile storing their required first name and last name, while their school linkage is handled via school membership. Superadmin, parent, and student accounts do not use a staff profile.
- Parent profiles store the parent's first and last name, referencing a `UserAccount` with the `PARENT` role. Shared contact details remain in `UserAccount`.
- Student profiles store minimal student data: first name, last name, school number (modeled as text up to 50 characters preserving leading zeros, unique within the school), school, classroom, active/inactive enrollment status, parent association, and student login account reference (for high-school students). Date of birth, home address, and national identity numbers are not collected. Grade level is derived from the assigned classroom.
- School administrators and vice-administrators can update an active student's profile (school number, first name, last name, and classroom) within their school. Editing archived student profiles is prohibited.
- When a student leaves a school, an authorized administrator can soft-archive that school's student enrollment (`active = false`). Any linked high-school login is deactivated in the same transaction. The student's stable ID and identity remain. A new school can look up that ID, review the student's name and previous school number, edit school-specific information, and create a new enrollment. Only one school enrollment may be active at a time.
- When a student moves between high schools, the existing student account, username, and password are retained; no new password is issued. A student moving from primary/middle school to high school receives a login the first time they enter high school. Primary/middle students have no login, even after school transfer. The previously linked parent is carried forward unless the receiving school selects another registered parent.
- An authorized administrator can restore an archived profile for the same school only if the student has no active enrollment elsewhere. Restoration preserves any existing student password and advances its credential version so previously issued tokens cannot be reused. Parent accounts are unaffected.
- Every user account has exactly one role. A single account cannot combine roles. If one person needs both teacher and parent access, they use two separate accounts with separate usernames and credentials. A student login account cannot also be a parent account.
- A parent account may be linked to students across multiple schools. Archiving the parent's registration at one school removes only that school's parent access; the account and other schools remain active. A student has at most one linked parent account. Parent credentials and profile identity are shared; school registrations and student records remain school-scoped.

## 7. Message status

Direct messages support in-app read/unread status. This is separate from announcement read receipts, which are excluded from the first version. The first version does not send email or push notifications and does not provide real-time chat delivery.

## 8. Non-goals

- System audit-log screens and a full audit trail.
- Multiple parent/guardian accounts accessing the same student.
- Student-to-student, parent-to-parent, or student-to-parent direct messaging.
- Grades, attendance, exams, and timetables.
- Academic-year tracking and multi-year classroom history.
- Automatic student promotion and academic-year processing.
- Collection of student date of birth, home address, or national identity number.

## 9. Confirmed profile policy

For the first version, names and account identifiers are read-only to users. Users may update their own phone number and change their email through the verification flow. School administrators and vice-administrators may correct school-managed student, teacher, and parent names within the documented school scope.

## 10. Language

English is the required language for the project documentation and initial application interface because the course is taught in English. Turkish interface support may be added later.

## 11. School levels and student login

The platform treats school level as one of three distinct values. Each school record represents exactly one level. If a broader institution operates multiple levels, each level is represented as a separate school record (for example, Aktürk Primary School and Aktürk Middle School):

- **Primary school:** grades 1–4. Students do not sign in; their parent accesses their view. Parent association is required.
- **Middle school:** grades 5–8. Students do not sign in; their parent accesses their view. Parent association is required.
- **High school:** grades 9–12. Every student receives a student login account upon enrollment. A parent may also be linked to the student profile if requested by the parent.

A student's current grade is derived from their assigned classroom and must be valid for the school's level. A student number is unique within its school, modeled as text up to 50 characters to preserve leading zeros. A username is unique across the whole platform. Parent accounts are platform-wide identities and may link to children at multiple schools; selecting a child switches the parent into that child's school context.

## 12. ClassBridge IDs and school transfers

- IDs are generated by the system, randomly, are at least six digits (currently 12 digits), and cannot be changed. Prefixes identify roles: parent `300`, student `400`, and teacher `500`; administrator roles use their own prefixes. Role IDs are separate: a teacher who also has a parent account receives two IDs.
- A teacher transfer starts after the former school archives the teacher. The receiving school looks up the teacher by ID, reviews shared name and contact details, chooses a branch for its own school, and activates a membership. The teacher keeps the existing username and password. No second active school membership is allowed.
- A student transfer starts after the former school archives the student's enrollment. The receiving school looks up the stable student ID, receives the shared name and previous school number as editable suggestions, and sets the new school's number/classroom. Student names belong to the shared identity; school number and classroom belong to each enrollment.
- A transferred high-school student keeps their existing login credentials. A student entering high school for the first time receives a username and one-time temporary password. Primary- and middle-school students never receive login accounts; parent access continues through an active parent registration and local student link.
- A parent can register the same account in multiple school directories by parent ID. School registration and child links are managed per school. Archiving a registration at one school does not deactivate the shared account or affect other schools.
- Authenticated school administrators may see full email and phone details returned by an ID lookup. Looking up an ID does not grant membership or student-record access; a separate authorized registration/enrollment action is required.

## 12. School identification

School names are not unique across the platform. Every school has a unique system-generated internal ID. School selection screens should display the school name together with its province/city and district so that similarly named schools can be distinguished. A user-managed school code is not required.
