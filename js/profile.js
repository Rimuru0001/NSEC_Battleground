import { requestJson } from './service.js';

export function renderAvatar(container, name, photo) {
  if (photo) {
    const image = document.createElement('img');
    image.src = photo;
    image.alt = '';
    container.replaceChildren(image);
  } else {
    container.textContent = name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0]).join('').toUpperCase();
  }
}

async function resizePhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10_000_000) {
    throw new Error('Choose a JPEG, PNG, or WebP photo up to 10 MB.');
  }
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const cropSize = Math.min(image.width, image.height);
    context.drawImage(image, (image.width - cropSize) / 2, (image.height - cropSize) / 2, cropSize, cropSize,
      0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    image.close();
  }
}

export function bindProfile({ onSave, onExpired }) {
  const dialog = document.querySelector('#profile-dialog');
  const form = dialog.querySelector('form');
  const { name, displayName, studentId, stream, yearOfStudy, photo: fileInput } = form.elements;
  const avatar = dialog.querySelector('#profile-avatar');
  const remove = dialog.querySelector('#remove-profile-photo');
  const cancel = dialog.querySelector('#cancel-profile');
  const save = dialog.querySelector('#save-profile');
  const error = dialog.querySelector('#profile-error');
  let photo;

  function preview() {
    renderAvatar(avatar, displayName.value.trim() || name.value, photo);
    remove.hidden = !photo;
  }

  function showError(message = '') {
    error.textContent = message;
    error.hidden = !message;
  }

  form.addEventListener('input', event => {
    if (event.target === name || event.target === displayName) preview();
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) {
      save.disabled = false;
      return;
    }
    save.disabled = true;
    showError();
    try {
      const resized = await resizePhoto(file);
      if (!dialog.open || fileInput.files[0] !== file) return;
      photo = resized;
      preview();
    } catch (error) {
      if (!dialog.open || fileInput.files[0] !== file) return;
      showError(error instanceof DOMException ? 'Could not open this photo.' : error.message);
    } finally {
      if (fileInput.files[0] === file) {
        fileInput.value = '';
        save.disabled = false;
      }
    }
  });

  remove.addEventListener('click', () => {
    fileInput.value = '';
    photo = null;
    save.disabled = false;
    showError();
    preview();
    fileInput.focus();
  });

  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => {
    if (cancel.disabled) event.preventDefault();
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (save.disabled) return;
    form.querySelector('fieldset').disabled = cancel.disabled = save.disabled = true;
    showError();
    try {
      const { profile } = await requestJson('/api/student/profile', {
        method: 'PUT', body: {
          name: name.value, displayName: displayName.value, photo,
          studentId: studentId.value, stream: stream.value,
          yearOfStudy: yearOfStudy.value ? yearOfStudy.valueAsNumber : null
        }
      });
      dialog.close();
      onSave(profile);
    } catch (error) {
      if (error.status === 401) onExpired();
      else showError(error.message);
    } finally {
      form.querySelector('fieldset').disabled = cancel.disabled = save.disabled = false;
    }
  });

  return user => {
    form.reset();
    name.value = user.name;
    displayName.value = user.displayName;
    studentId.value = user.studentId ?? '';
    stream.value = user.stream ?? '';
    yearOfStudy.value = user.yearOfStudy ?? '';
    photo = user.photo;
    save.disabled = false;
    showError();
    preview();
    dialog.showModal();
  };
}
