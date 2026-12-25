# Security

Miso handles resumes and mailboxes, so we want to hear about every weakness.

**How to tell us:** use [Report a vulnerability](https://github.com/Furqan-7/Miso/security/advisories/new) on GitHub. Only you
and we can read it. Please don't open a public issue, and don't write about it elsewhere before it's fixed.

**What helps:** what somebody could do with it, the steps to see it, and which version you looked at (laptop or online).

**What happens then:** we answer as soon as we can, tell you what we think and what we do about it, and name you in the
release notes if you like. We can't pay rewards.

**Please** try things only on your own copy of Miso or with your own account. Don't read, change or delete other people's
data, don't send emails to strangers, and don't try to make the website stop working.

**Which versions get fixes:** the newest release, and the website. Laptops hear about a new version by themselves.

## Good to know

- On a laptop, everything Miso knows is in its data folder. It protects that from other users of the computer, but not from
  somebody who can use your account there, or who takes out a disk that isn't encrypted.
- On a server, whoever has both the server and its `ENCRYPTION_KEY` can read what's stored. The
  [server guide](deploy/README.md) says how to protect them.
