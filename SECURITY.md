# Security

ClipSpindle decodes media you give it, runs the programs a project names, and serves a page over
the functions the command line calls. That is enough surface to warrant saying where a hole goes.

## Where to report one

Through the private advisory flow on this repository:

https://github.com/seven-lynx/clipspindle/security/advisories/new

An advisory stays a draft only you and the maintainer can read until it is published, so a report
that turns out to be a hole is not a hole for everybody else while it is being fixed. Please do not
open an issue for one: an issue is public the moment it is written, and a report good enough to fix
is a report good enough to use.

Report it even if you are not sure it is a hole. Deciding that is the maintainer's job, and a
report that closes as not-a-hole costs one reply.

## What to expect

- An acknowledgement within seven days, and a decision - fixed, not a hole, or out of scope - as
  soon as there is one to make.
- Credit in the advisory when it is published, unless you would rather there were none.

## What is a hole

- **A path out of the project.** A project-relative path is how every file the tool touches is
  named. One that resolves above the directory the project lives in - through `..`, through an
  absolute path, through a template - is a hole, and so is a `..` that escapes `gui/` and reaches
  the page's file handler.
- **A command the project did not name.** The renderer, the probe and a generation runtime are
  programs a project states by name. Anything that ends up running a different program, or the
  stated one with arguments the project did not write, is a hole.
- **A page that serves something outside `gui/`.** The local server answers two literal files and
  five endpoints, and a request for anything else is a 404. Anything that leaves that set is a
  hole, whatever the request looks like.
- **A secret read from a file it should not read.** ClipSpindle holds no credential of its own and
  needs none. A run that reads another program's token, key or password is a hole.

## What is not

- **A local page reachable from the machine that serves it.** The server binds `127.0.0.1` on
  purpose. Anything already running on that machine can read the files the tool writes without
  asking the page, so a request from there is not an escalation.
- **A model, a runtime or an `ffmpeg` build doing something wrong.** Those are not this project's
  code. Report it to them. When it is the tool's handling of their output that goes wrong, that is
  ours, and the first list is where it belongs.
- **A denial of service you started yourself.** A project file large enough to exhaust memory, or a
  render asked for on a machine that cannot draw it, is a run that was asked to fail.
