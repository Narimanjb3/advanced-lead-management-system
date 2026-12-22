# Lead access policy

The built-in `sales_manager` and `sales_rep` roles can access only leads directly assigned to their own user ID. This server-side restriction also applies to lead lists, exports, follow-ups, activities and lead-based reports, even if their user scope is configured more broadly. Administrators and other roles retain their existing permissions and scope.

Sales managers may assign a lead they can access to a permitted team member. Once reassigned, the lead is no longer visible to the manager unless assigned back. New leads created by a sales manager without an explicit assignee default to that manager. Custom roles retain their configured scope.

This update requires no database migration. Deploy the PHP files from the matching release package without replacing `crm-private/config.local.php`, and verify both positive and negative access with separate test accounts before using production data.
