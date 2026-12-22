// How long an E2E assertion waits for a figure the SERVER computes before it can be drawn (Bảng biến thiên).
//
// The default assertion wait is 5 s. A Bảng biến thiên is proven by five sequential `spawn` jobs (derivative, domain,
// stationary points, derivative sign, extrema) in `compute_verified_bbt`; on an idle machine that took 1.25-2.2 s, and on a
// loaded one the Bàn làm việc spec saw `POST /api/v1/visuals/bbt` answer after 5021 ms (S7, 2026-12-11), 20 ms past the wait.
// The window is the server's own limit: each job has a 5 s deadline (`JobRunner.run`, `timeout=5`), so five of them are bound
// by 25 s. A server that really hangs answers 504 `job_timeout` well inside it and the UI shows an alert, which the test still
// fails on; this window only stops a slow-but-correct answer from being called a failure. It is below the 45 s test timeout.
// It applies to the one assertion that waits for the server's table, never to the whole suite and never to what is asserted.
export const SERVER_FIGURE_TIMEOUT = 25_000;
