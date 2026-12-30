api.onBar(text => (document.getElementById('t').textContent = text));
document.getElementById('b').onclick = () => api.barStop();
