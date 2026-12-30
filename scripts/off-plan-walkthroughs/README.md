# Walkthroughs for agents' off-plan projects

Since 27 Nov 2026 agents are told (in the walkthrough film and on WhatsApp) to
send their off-plan projects with the floor plan of each home type, and that
makaug makes the walkthrough video and the 3D walk-around from those plans as
part of their plan. This is how a request moves, and what the team does.

## The loop

1. **The agent sends the project** to the makaug WhatsApp: its name, place, home
   types with sizes and prices, completion and payment plan. Agent 007 reads it
   as off-plan (`employeeCaptionLooksOffPlan`), saves a review listing and opens
   a draft on the off-plan desk. Without floor plans, the saved reply asks for
   them ("🎬 Walkthrough video — included in your plan…"). An agent who only asks
   ("how do I send my off-plan project?", "walkthrough") is told what to send,
   and the team hears who asked.
2. **The floor plans arrive**, with the project or after it: a photo the photo
   check calls a floor plan (`floor_plan` in `classifyWhatsappListingPhoto`), a
   file or reason that names one, or a PDF in an off-plan project's messages.
   `services/offPlanWalkthroughRequestService.js` (`requestWalkthrough`):
   - keeps them on the project (its floor plans while it is in review; on a
     live page they wait in the project update until staff accept it),
   - opens a walkthrough job on the off-plan desk ("Brief ready · awaiting
     render"), or adds them to the open one,
   - tells the team: "🎬 *Walkthrough to make — <project>*" with the plans,
   - thanks the agent when they sent the plans after the project ("🎬 Got the
     floor plan for …"); with the project, the saved reply says it.
3. **The team makes the walkthrough** (below), adds the video on the off-plan
   desk ("Add rendered video") and approves it.
4. **The agent is told**: approving the job (`PATCH /walkthroughs/:id`, status
   `approved`) sends the agent who asked the link on WhatsApp, once
   (`notifyWalkthroughReady`), and the team hears it went. Like everything the
   makaug number sends, it waits until the agent has written in the last 7
   days, and never goes between 22:00 and 07:00. A brief staff open themselves
   sends nobody anything.

## Making the walkthrough

Vanta House (`assets/off-plan/vanta-house/`) is the model to copy.
Savanna Rise (`assets/off-plan/savanna-rise/`, 29 Dec 2026) is the second: its
tour page was made from the Vanta House page, with the homes typed in metres
from the developer's dimensioned plans (`R()`, `V()` and `A()` at the top of the
page turn metres into the page's grid). Its films are full HD:
`WIDTH=1920 HEIGHT=1080 SCALE=1.5 CRF=23 MAXRATE=2200k node scripts/off-plan-tour-film.js savanna-rise 2bed modern 16.4`.
Its duplex penthouse is two homes on the page, `penthouse` (the lower floor,
whose data names `next: 'penthouseup'`) and `penthouseup`: the guided walk
carries on up the stairs, and filming `penthouse` gives one film of both floors.
Outside its windows is a small 3D neighbourhood (`makeTown` on the page), with
the skyline turned to lie as it does from Bugolobi; a home can say how high it
stands with `height` (metres above the ground, 30 unless given).
`tests/savanna-rise-1229.test.js` checks a new page the same way: doors in
walls, every room reached, a walk clear of walls and furniture.

A floor plan on the project page is the developer's own picture, never one of
ours: on 30 Dec 2026 the project's agent asked for our pictures from above to
come off, and sent the plans to use. Each is kept as `floor-plan-<home>.jpg` and
listed in the project's `floor_plans` with its `unit_key`; the project page shows
what that list holds. `assets/off-plan-unit-viewer.js` puts a pin on the picture
for each room of the walk-around. Lay the 3D home out the same way round as the
plan the page shows: the first Savanna homes were read from the other hand of
the same plans, so every room was on the wrong side of the picture. The test
works out each pin's place in metres and checks that it stands in the same room
of the 3D home.

Pictures a developer sends on WhatsApp reach the desk as links to our media
relay. The images and floor-plans routes copy them onto our storage; for a
project that already holds relay links, `POST /api/admin/off-plan/developments/:id/media/rehost`
moves them.

1. Read each floor plan into a concept layout in metres:
   `assets/off-plan/<slug>/walkthrough-layouts.json`, one unit per home type
   (`rooms`, `walls` with door and window openings, `furniture`, `lights`, the
   camera `path`). The note says the developer's finishes and dimensions govern.
2. Copy `assets/off-plan/vanta-house/tour.html` for the project and point it at
   the new layouts.
3. Film each home: `node scripts/off-plan-tour-film.js <slug> <home> <style> [clock]`
   writes `tour-<home>.mp4` and its poster beside the tour page.
4. Put the films on the project (`extra_fields.walkthroughs`: `unit_key`,
   `video_url`, `poster_url`, `tour_url` `/off-plan/<slug>/tour?home=<home>`,
   `layout_url`, `label`), add the video to the walkthrough job and approve it.
   A film or picture that replaces one of the same name needs a new address:
   Cloudflare keeps `/assets` for four hours, and on 30 Dec 2026 buyers would
   have gone on seeing the old films. Add the day to it on the project
   (`…/tour-2bed.mp4?v=20261230`), for its poster and floor plan too.
