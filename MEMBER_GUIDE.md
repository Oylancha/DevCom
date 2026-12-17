# Offscript — Member & Admin Guide

Offscript uses GitHub-backed ownership enforcement so every member logs into `/admin/` with their **own** GitHub token and can freely update their own work while protecting everyone else's profiles and projects.

---

## Part 1: Guide for Members (Send This to Your Team)

### What You Can Edit
When you sign into [Offscript Admin](https://oylancha.github.io/DevCom/admin/):
* **Your own profile:** Update your bio, role, location, avatar photo, education, languages, hobbies, tech stack, and personal links (except your GitHub username link, which identifies you).
* **Your personal projects & shared group projects:** Edit or add projects where your profile is listed as a contributor (you cannot delete shared group projects or remove your teammates).
* **News & Updates:** Publish new devlogs/updates and edit posts where you are listed as an author.
* **Locked (`🔒`):** Other members' profiles, projects you are not part of, and global homepage settings can only be changed by the repository admin (`@Oylancha`).

### Step-by-Step Setup (First Time Only)
1. **Accept the GitHub Collaborator invite** sent by Islam (`@Oylancha`) in your email or GitHub notifications.
2. **Create your GitHub token:**
   * Open **GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic)**.
   * Click **Generate new token (classic)**.
   * Give it a name like `Offscript Admin`, pick an expiration, and check **only** the **`public_repo`** box.
   * Click **Generate token** and copy the token (`ghp_...`).
3. **Sign into the Admin Panel:**
   * Open `https://oylancha.github.io/DevCom/admin/`.
   * Paste your token and click **Sign in with GitHub**.
   * The top bar will show `Member · @your-username (PR mode)`.
4. **Publish your edits:**
   * Edit your profile, projects, or news updates.
   * Click **↑ Submit Changes (PR)**.
   * GitHub automatically runs validation checks (`Validate Build` + `Ownership Gate`), merges your PR cleanly within ~1–2 minutes, and deploys the live site automatically. You do not need to touch Git or wait for manual approval when editing your own content.

---

## Part 2: One-Time GitHub Setup Checklist for `@Oylancha`

Run these once inside **GitHub → `Oylancha/DevCom` → Settings** after pushing these files:

1. **Link & Invite Collaborators:**
   * Confirm every member's YAML in `src/content/members/*.yaml` has their exact `links.github` URL (e.g. `https://github.com/Nyctasha228`).
   * Go to **Settings → Collaborators → Add people** and invite each member (`Write` collaborator access).
2. **Allow Auto-Merge & Deploy Workflows:**
   * Go to **Settings → General → Pull Requests**: check **Allow squash merging** and **Automatically delete head branches**.
   * Go to **Settings → Actions → General → Workflow permissions**: select **Read and write permissions** and check **Allow GitHub Actions to create and approve pull requests**.
3. **Create the Branch Ruleset on `main`:**
   * Go to **Settings → Rules → Rulesets → New ruleset → New branch ruleset**:
     * **Ruleset Name:** `Protect main`
     * **Enforcement status:** `Active`
     * **Bypass list:** Add **Repository admin** (so you keep direct push/override access as owner)
     * **Target branches:** Add target → **Include default branch** (`main`)
     * **Branch rules:**
       * Check **Restrict deletions**
       * Check **Block force pushes**
       * Check **Require a pull request before merging** (Required approvals: `0`, since the automated `Ownership Gate` + `Validate Build` checks guard member PRs)
       * Check **Require status checks to pass** → add required checks **`Validate Build`** and **`Ownership Gate`**
     * Click **Create**.
