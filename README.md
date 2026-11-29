# Web-Based Complaint and Issue Management System

This is a complaint system MVP.

MCA internship project using React, Node.js, Express, MongoDB and Mongoose.

## Run the local demonstration on Windows

1. Install Node.js 20 or later.
2. Extract this ZIP to a normal folder on your computer.
3. Double-click `Run_Demo.bat`. The first run installs project packages and may download a temporary MongoDB runtime, so internet access is needed once.
4. When the two local services are ready, open `http://127.0.0.1:5173/` in a browser.

Demo login password: `DemoPass123!`

Accounts:

- Employee: `employee@example.test`
- Staff: `rahul.staff@example.test` or `priya.staff@example.test`
- Department Manager: `manager@example.test`
- Super Admin: `admin@example.test`

This demo uses a temporary in-memory database. Complaints and changes are erased when the API window closes. Use a configured MongoDB database for persistent data or deployment. Never deploy the demo password or demo secret.

## Development commands

- Install: `npm run install:all`
- Run tests: `npm test --prefix server`
- Build the web app: `npm run build --prefix client`
- Run the local demo: `npm run demo`

The integration tests use an isolated temporary MongoDB instance and do not change a real database.
