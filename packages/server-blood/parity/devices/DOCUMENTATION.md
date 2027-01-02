# Scenes of enterprise mode, connected devices and access

`run.ts` plays the scenes on both servers and compares what they did. `play.ts` plays one scene on one server in a network namespace of its own, started by the command a person starts. Scenes are in `enterprise.ts` (policies), `device.ts` (from the link to the last request), `relay.ts` (a phone outside the network), `access.ts` (sign-ins and tunnels) `slow.ts` (an OpenCode that takes its time) and `fault.ts` (why a relay cannot be reached). `seed.ts` is the profile an old server left, `calm.ts` hides random and clock values. What the scenes proved is in `reports/enterprise-devices.md`.

## Running

`bun devices/run.ts <old checkout> <server binary>` takes:

- `--only <regexp>`, `--jobs <number>` (4 by default) and `--out <found.json>`.
- `--pair old-old`: what differs is noise.
- `--accepted <list.tsv>`: differences somebody decided about, as patterns of the scene, the step and the values, then why. In a full run a line that matches nothing is reported, so it gets removed.
- `--record <cases.json.gz>` keeps what the old server did. With an empty server binary only the old one plays. With `--only` the other recorded scenes stay.
- `--replay <cases.json.gz>` plays only the new server against a recording. Set `PARITY_VERSION` to the version the recording was made with.

`SLOW=1` prints slow requests, `KEEP_LOG=1` keeps the server log beside the result, `PROGRESS=1` names finished scenes, `PATIENCE` is the limit for a scene in seconds.

`bun devices/play.ts <old|blood> <place> <scene> <out.json>` needs the package `run.ts` puts together.

## The world of a scene

- Both servers listen on the same port and see the same paths, so their answers need little cleaning. The namespace already gives root, so the `sudo` of `world.ts` is replaced by one that only runs the command.
- A bridge with nothing behind it stands for the network card. Without a card every scene about the network would pass empty. A server told to take one address answers nowhere else, so its health is asked there.
- The environment holds only what a person's shell holds. Whatever else the server needs, its own command has to give it.
- The stand-in OpenCode sends a heartbeat as a real one does. Silent for 20 seconds it is taken for dead, and both servers answer 503 while they connect again.
- A scene begins when OpenCode answers. How long it takes to start is no part of a scene.
- Stopping signals the server itself, as a service manager does, because bwrap would end at once and take it along. Then the port has to be free, or the next start takes a child of the old server for the new one.
- Something a scene started may outlive it and hold its error pipe open, so `run.ts` waits for that text only a second.

## Why the scenes are as they are

- The policy is read at each request, so one server lives through all policies.
- Both servers answer a webhook with "starting" for a moment after they start. Scenes with webhooks wait until that has passed.
- A request that reached OpenCode is noted beside its answer, because a refusal must come before it.
- Requests to the outside are compared as a set. How often a server looks at the same list is its own business.
- `profile of the old server` matters most: everybody's devices were connected by the old server. Other `profile` scenes have fields an older release never wrote, files somebody else touched, and rights a home with umask 002 or a restored copy leaves behind.
- The same phone connecting again replaces itself, and its earlier key ends.
- `a signing key of the person` is somebody who starts several servers behind one address and gives them one key for signing.
- Scenes `listen on` vary the command line and the variable, because both have a say in where the server listens.
- A server without a password lets in everybody on its own computer. A stranger from the relay still needs the key of a device.
- After a restart the server has not met an earlier session, so `access, tunnel` tries one before and after.
- In `access, many sign-ins` every command with the password signs in once while a page stays open beside them.
- In `access, slow OpenCode` the second question comes after six seconds. Blood asks for the document again in the background and knows about a second later than the old server.

- `fault.ts` needs a name that does not exist, and `.invalid` is reserved for that. The network trap of the stand does not report such names.
- A relay with several addresses that refuses all of them gives "control socket closed (1006)" in the old server, because Node.js puts no words into that error. No scene has it: glibc takes one address per name from a hosts file.

## What is left out of the comparison

- `openchamber:session-todos` in what a phone hears. Both servers say it once after connecting to OpenCode, and whether the phone listens by then is chance.
- Whether the first attempt to reach a relay has failed by the time `relay/enable` answers. The words themselves are compared in `fault.ts`.
- In a refused certificate, the advice to start Node.js with another option, and in `write EPROTO` the numbers and source file of OpenSSL. In a failed `git clone`, the folder and options each server uses for itself.
