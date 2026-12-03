TaskFlow
Complete Full-Stack Project Specification

Difficulty: Intermediate–Advanced
Project Type: Full-Stack Web Application
Architecture: Client-Server
AI Integration: None
Agents: None

1. Project Overview

Build a modern project management platform where users can organize projects, manage tasks, collaborate with team members, track deadlines, and monitor productivity.

The application should feel like a simplified combination of Trello, Linear, and Asana.

2. Technology Stack
Frontend
React
TypeScript
Next.js
Tailwind CSS
Recharts
Backend
Python
FastAPI
SQLAlchemy
Pydantic
Database
PostgreSQL
Redis (optional)
Infrastructure
Docker
Docker Compose
Git
3. Core Features
3.1 Authentication

Implement:

User registration.
Login and logout.
Password hashing.
Email verification.
Password recovery.
Session management.
JWT authentication.
Protected routes.
3.2 Dashboard

Create a dashboard displaying:

Total projects.
Active tasks.
Completed tasks.
Overdue tasks.
Upcoming deadlines.
Recent activity.
Productivity statistics.
3.3 Project Management

Users must be able to:

Create projects.
Edit project details.
Delete projects.
Archive projects.
Assign team members.
Set project deadlines.
Set project priorities.
Track project progress.
3.4 Task Management

Every task must support:

Title.
Description.
Status.
Priority.
Due date.
Creation date.
Assigned user.
Project association.
Tags.
Comments.
Attachments.

Task statuses:

Backlog
To Do
In Progress
In Review
Completed
3.5 Kanban Board

Create a drag-and-drop Kanban board.

Requirements:

Move tasks between columns.
Reorder tasks.
Update task status automatically.
Filter by priority.
Filter by assigned user.
Search tasks.
Display overdue tasks.
Save changes to the database.
3.6 Team Collaboration

Implement:

Team creation.
Member invitations.
Member removal.
Role management.
Task assignment.
Task comments.
Activity history.

Roles:

Owner
Administrator
Member
Viewer
3.7 Notifications

Implement notifications for:

New task assignments.
Upcoming deadlines.
Overdue tasks.
New comments.
Project invitations.
Status changes.

Include read/unread states and notification history.

3.8 Analytics

Create an analytics dashboard showing:

Tasks completed per week.
Tasks completed per user.
Project completion percentage.
Overdue task percentage.
Average task completion time.
Team productivity.

Use charts and graphs to visualize statistics.

4. Database Architecture

Create the following PostgreSQL tables.

Users
id
username
email
password_hash
avatar_url
created_at
updated_at
Projects
id
name
description
owner_id
status
priority
start_date
deadline
created_at
updated_at
Tasks
id
project_id
assigned_user_id
title
description
status
priority
due_date
created_at
updated_at
Teams
id
name
owner_id
created_at
TeamMembers
id
team_id
user_id
role
joined_at
Comments
id
task_id
user_id
content
created_at
Notifications
id
user_id
title
message
is_read
created_at
Attachments
id
task_id
uploaded_by
filename
file_path
file_size
created_at
ActivityLogs
id
user_id
project_id
task_id
action
metadata
created_at

Include:

Foreign keys.
Database indexes.
Unique constraints.
Proper relationships.
Database migrations.
Transaction handling.
5. Backend API

Implement REST API endpoints.

Authentication
POST /api/auth/register
POST /api/auth/login
POST /api/auth/logout
POST /api/auth/refresh
POST /api/auth/forgot-password
POST /api/auth/reset-password
GET /api/auth/me
Projects
GET /api/projects
POST /api/projects
GET /api/projects/{id}
PUT /api/projects/{id}
DELETE /api/projects/{id}
POST /api/projects/{id}/archive
Tasks
GET /api/tasks
POST /api/tasks
GET /api/tasks/{id}
PUT /api/tasks/{id}
DELETE /api/tasks/{id}
PATCH /api/tasks/{id}/status
PATCH /api/tasks/{id}/assign
Teams
GET /api/teams
POST /api/teams
GET /api/teams/{id}
PUT /api/teams/{id}
DELETE /api/teams/{id}
POST /api/teams/{id}/members
DELETE /api/teams/{id}/members/{user_id}
Comments
GET /api/tasks/{id}/comments
POST /api/tasks/{id}/comments
DELETE /api/comments/{id}
Notifications
GET /api/notifications
PATCH /api/notifications/{id}/read
PATCH /api/notifications/read-all
DELETE /api/notifications/{id}
Analytics
GET /api/analytics/overview
GET /api/analytics/projects
GET /api/analytics/tasks
GET /api/analytics/team
6. Frontend Pages

Build the following pages:

Landing page
Registration page
Login page
Forgot password page
Main dashboard
Projects overview
Project details
Kanban board
Task details
Team management
Notifications
Analytics dashboard
User profile
Application settings
7. Advanced Requirements

These requirements make the project significantly more challenging.

7.1 Real-Time Updates

Use WebSockets to:

Notify users about task updates.
Synchronize Kanban boards.
Broadcast new comments.
Update notifications instantly.
7.2 Drag and Drop

Implement:

Dragging tasks between columns.
Reordering tasks.
Persistent ordering.
Optimistic frontend updates.
Error recovery if saving fails.
7.3 Search and Filtering

Support:

Full-text task search.
Project filtering.
User filtering.
Priority filtering.
Status filtering.
Date-range filtering.
Sorting and pagination.
7.4 File Uploads

Allow users to:

Upload task attachments.
Download attachments.
Delete attachments.
View file information.

Validate file types, sizes, and user permissions.

7.5 Permissions

Implement role-based access control.

Examples:

Viewers cannot modify tasks.
Members can manage their permitted tasks.
Administrators can manage team resources.
Owners have full project and team control.

Enforce permissions on the backend, not just the frontend.

8. Security Requirements

Implement:

Secure password hashing.
Input validation.
SQL injection protection.
XSS protection.
CSRF protection where applicable.
Rate limiting.
Secure session handling.
Authorization checks.
File upload validation.
Environment variables for secrets.
Audit logging.
9. Testing Requirements

Write automated tests for:

Backend
Authentication.
User permissions.
Project CRUD.
Task CRUD.
Task assignment.
Comments.
Notifications.
Analytics calculations.
Frontend
Component rendering.
Form validation.
Authentication flows.
Kanban interactions.
Error states.
Integration
Registration and login.
Project creation.
Task creation.
Task assignment.
Team collaboration.

Suggested tools:

Pytest.
Vitest.
React Testing Library.
Playwright.
10. Docker Configuration

The complete application must run through Docker Compose.

Required services:

frontend
backend
postgres
redis (optional)

A user should be able to start the application with:

bash
docker compose up --build

11. Suggested Folder Structure
text
taskflow/
│
├── frontend/
│   ├── src/
│   │   ├── app/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── stores/
│   │   ├── types/
│   │   └── utils/
│   ├── public/
│   └── package.json
│
├── backend/
│   ├── app/
│   │   ├── api/
│   │   ├── core/
│   │   ├── models/
│   │   ├── schemas/
│   │   ├── services/
│   │   ├── repositories/
│   │   ├── middleware/
│   │   └── main.py
│   ├── tests/
│   ├── migrations/
│   └── requirements.txt
│
├── infrastructure/
│   └── docker/
│
├── docker-compose.yml
├── .env.example
├── .gitignore
└── README.md

12. Development Milestones
Milestone	Deliverable
1	Project setup and Docker
2	Database and migrations
3	Authentication
4	Project management
5	Task management
6	Kanban board
7	Team collaboration
8	Notifications
9	Analytics
10	WebSockets
11	Testing and security
12	Production deployment
13. Final Acceptance Criteria

The project is considered complete when:

Users can register and log in.
Users can create and manage projects.
Users can create and manage tasks.
Tasks can be assigned to team members.
The Kanban board supports drag and drop.
Task changes persist in PostgreSQL.
Teams support multiple permission levels.
Users can comment on tasks.
Notifications work correctly.
Analytics display real database information.
WebSocket updates work.
File uploads are secure.
Backend permissions are enforced.
Automated tests pass.
Docker Compose starts the complete application.
Documentation explains installation and usage.
14. Ultimate Challenge

After completing the application, perform this scenario:

Register three different users.
Create a team.
Invite the other two users.
Create a project.
Assign tasks to different team members.
Move tasks across Kanban columns.
Add comments and attachments.
Trigger notifications.
Complete several tasks.
Verify that analytics reflect the changes.
Open the application in multiple browser sessions.
Verify that real-time updates synchronize correctly.
Restart the Docker containers.
Confirm that all application data remains intact.

The application must work without manually modifying the database.

Final Goal

Deliver a fully functional, secure, responsive, production-oriented project management application.

The focus is on clean architecture, maintainable code, reliable database operations, good UX, security, and comprehensive testing.
