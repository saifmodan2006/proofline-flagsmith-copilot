const question = document.querySelector('#question');
const eventName = document.querySelector('#eventName');
const stack = document.querySelector('#stack');
const toast = document.querySelector('#toast');
const commandsPanel = document.querySelector('#commandsPanel');
const approvedBanner = document.querySelector('#approvedBanner');
let toastTimer;

function slug(value) {
  return value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'product_experiment';
}
function friendlyEvent(value) {
  const words = value.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Conversion event';
}
function experimentTitle(value) {
  const cleaned = value.replace(/[?!.]/g, '').trim();
  if (!cleaned) return 'Product experiment';
  const lower = cleaned.toLowerCase();
  if (lower.includes('demo')) return 'Demo booking clarity';
  if (lower.includes('checkout') || lower.includes('purchase')) return 'Checkout clarity';
  if (lower.includes('sign up') || lower.includes('signup') || lower.includes('register')) return 'Signup conversion';
  if (lower.includes('onboard')) return 'Onboarding momentum';
  if (lower.includes('pricing')) return 'Pricing page proof';
  const first = cleaned.split(' ').slice(0, 3).join(' ');
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}
function updatePlan() {
  const q = question.value.trim();
  const ev = slug(eventName.value);
  document.querySelector('#charCount').textContent = `${question.value.length} / 180`;
  document.querySelector('#metricEvent').textContent = ev;
  document.querySelector('#checkEvent').textContent = ev;
  document.querySelector('#metricName').textContent = friendlyEvent(eventName.value);
  document.querySelector('#expName').childNodes[0].textContent = experimentTitle(q) + ' ';
  const audience = q.toLowerCase().includes('visitor') ? 'visitors' : 'qualified users';
  const action = q.toLowerCase().includes('demo') ? 'complete a demo booking' : q.toLowerCase().includes('checkout') ? 'complete checkout' : q.toLowerCase().includes('sign') ? 'complete sign-up' : friendlyEvent(eventName.value).toLowerCase();
  document.querySelector('#hypothesis').textContent = q
    ? `If we make the value proposition clearer, more ${audience} will ${action}.`
    : 'Add a question to draft a measurable hypothesis.';
  const name = q.toLowerCase().includes('checkout') ? 'Transparent total, earlier' : q.toLowerCase().includes('onboard') ? 'Guided first win' : 'Outcome-led headline';
  const copy = q.toLowerCase().includes('checkout') ? 'Show the full price and delivery details before the final step.' : q.toLowerCase().includes('onboard') ? 'Guide new users to one useful action in their first session.' : 'Lead with the result customers get, then explain how it works.';
  document.querySelector('#variantName').textContent = name;
  document.querySelector('#variantCopy').textContent = copy;
  document.querySelector('#editName').setAttribute('aria-label', `Edit experiment name, currently ${experimentTitle(q)}`);
}
function makePrompt() {
  const exp = experimentTitle(question.value);
  const flag = slug(exp).replace(/_+/g, '_');
  const ev = slug(eventName.value);
  return `I want to run a Flagsmith Experimentation test from this repository. Work step by step, verify each step, and stop on errors instead of guessing.\n\nExperiment brief\n- Question: ${question.value.trim() || '[write the question]'}\n- Success event (case-sensitive): ${ev}\n- Stack: ${stack.value}\n- Experiment name: ${exp}\n- Flag key: ${flag}\n- Variations: control (current experience) and outcome_led (the proposed treatment), allocated 50/50\n- Metric: occurrence of ${ev}, direction up\n\nGuardrails\n1. Inspect the app and locate the actual variant-rendering component, identity assignment, and success event. Check that the same stable identifier is used for experiment exposure and conversion. Confirm this SDK/version can send experimentation events. Do not invent an event or claim tracking works if the code does not send it.\n2. Check that the selected Flagsmith environment has a connected warehouse before creating anything. If it does not, stop and show the official warehouse setup guide. Keep all credentials out of the repo and output. Use the Flagsmith CLI v2+ and ask which project/environment if the current repo is not bound.\n3. Prepare a reviewable plan first. Create the multivariate flag with the value control; add outcome_led as a keyed variant (50% allocation). Create the occurrence metric for the exact event name and prepare the experiment with a 100% rollout. Do not start it. Show the planned API/CLI operations and proposed source diff, then wait for my approval before applying changes.\n4. After approval, apply only the reviewed source changes: initialize the supported Flagsmith SDK with events enabled, identify the user, get the experiment flag where the real UI renders, and track ${ev} at its real success point. Flush buffered events before exit where the SDK requires it. Do not commit, publish, or start the experiment automatically.\n5. Verify the code and generated configuration. Starting locks the flag and enables rollout, so leave the experiment in draft until I explicitly ask to start it. Never send synthetic or production traffic without a separate request.\n\nUse the official guides: https://docs.flagsmith.com/experimentation/set-up-with-a-coding-agent and https://docs.flagsmith.com/experimentation/run-an-experiment.`;
}
function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2400);
}
function refreshPlan() {
  updatePlan();
  showToast('Plan refreshed from your experiment question.');
}
question.addEventListener('input', updatePlan);
eventName.addEventListener('input', updatePlan);
document.querySelector('#buildPlan').addEventListener('click', refreshPlan);
document.querySelector('#reroll').addEventListener('click', refreshPlan);
document.querySelector('#loadExample').addEventListener('click', () => {
  question.value = 'Will a clearer value proposition increase completed demo bookings?';
  eventName.value = 'demo_booking_completed';
  stack.value = 'React';
  updatePlan();
  showToast('Example brief loaded. Edit any part to make it yours.');
});
document.querySelector('#newExperiment').addEventListener('click', () => {
  question.value = '';
  eventName.value = '';
  updatePlan();
  question.focus();
  showToast('New draft ready. Start with the question you want to test.');
});
document.querySelector('#editName').addEventListener('click', () => {
  const current = document.querySelector('#expName').childNodes[0].textContent.trim();
  const next = window.prompt('Experiment name', current);
  if (next && next.trim()) {
    document.querySelector('#expName').childNodes[0].textContent = next.trim() + ' ';
    showToast('Experiment name updated for this draft.');
  }
});
document.querySelector('#approveBtn').addEventListener('click', () => {
  const btn = document.querySelector('#approveBtn');
  if (!question.value.trim() || !eventName.value.trim()) {
    showToast('Add both an experiment question and a success event first.');
    (!question.value.trim() ? question : eventName).focus();
    return;
  }
  updatePlan();
  document.querySelector('#agentPrompt').textContent = makePrompt();
  commandsPanel.hidden = false;
  approvedBanner.hidden = false;
  document.querySelector('.approval-panel').classList.add('approved');
  btn.innerHTML = '<span>Plan staged for review</span><span>✓</span>';
  btn.setAttribute('aria-label', 'Plan staged for review');
  commandsPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  showToast('Review-ready agent prompt created. No external changes were made.');
});
document.querySelector('#copyPrompt').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(document.querySelector('#agentPrompt').textContent);
    document.querySelector('#copyPrompt').innerHTML = '✓ <span>Copied</span>';
    showToast('Agent prompt copied to clipboard.');
    setTimeout(() => { document.querySelector('#copyPrompt').innerHTML = '▢ <span>Copy agent prompt</span>'; }, 1800);
  } catch {
    showToast('Clipboard access was unavailable. Select and copy the prompt above.');
  }
});
document.querySelector('#settingsBtn').addEventListener('click', () => showToast('Use the Flagsmith CLI in your repository; credentials are never entered here.'));
document.querySelectorAll('.recent-item').forEach(item => item.addEventListener('click', () => {
  document.querySelectorAll('.recent-item').forEach(other => other.classList.remove('selected'));
  item.classList.add('selected');
  showToast(`Opened ${item.querySelector('b').textContent} preview.`);
}));
updatePlan();
