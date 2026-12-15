# CPU profile summary

Profile: eventflow-cpu-profile-2026-12-15T10-22-32-094Z-33032.cpuprofile

| Function            | Source                                                                                 |  Self ms | Total ms |
| ------------------- | -------------------------------------------------------------------------------------- | -------: | -------: |
| (idle)              | :0                                                                                     | 43413.60 | 43413.60 |
| mapEvent            | file:///C:/Users/User/Documents/eventflow-api/src/modules/events/events.repo.ts:1      | 14993.66 | 14993.66 |
| writeBuffer         | :0                                                                                     |  7523.43 |  7523.43 |
| serialize           | file:///C:/Users/User/Documents/eventflow-api/node_modules/fastify/lib/reply.js:1136   |  6761.07 |  6761.07 |
| writev              | :0                                                                                     |  3495.94 |  3495.94 |
| mapBooking          | file:///C:/Users/User/Documents/eventflow-api/src/modules/bookings/bookings.repo.ts:1  |  3404.42 |  3404.42 |
| (garbage collector) | :0                                                                                     |  3136.33 |  3136.33 |
| clock               | file:///C:/Users/User/Documents/eventflow-api/node_modules/postgres/src/types.js:132   |  2200.56 |  2200.56 |
| (program)           | :0                                                                                     |  1882.96 |  1882.96 |
| list                | file:///C:/Users/User/Documents/eventflow-api/src/modules/bookings/bookings.repo.ts:71 |  1345.03 |  5496.98 |
