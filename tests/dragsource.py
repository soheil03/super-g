#!/usr/bin/env python3
"""A window to drag files from, for tests/desktop.js: dragsource.py FILE..."""
import sys

import gi

gi.require_version('Gtk', '4.0')
from gi.repository import Gdk, Gio, Gtk

files = [Gio.File.new_for_path(path) for path in sys.argv[1:]]


def activate(app):
    label = Gtk.Label(label='Drag me')
    source = Gtk.DragSource(actions=Gdk.DragAction.COPY | Gdk.DragAction.MOVE)
    source.connect('prepare', lambda *_: Gdk.ContentProvider.new_for_value(Gdk.FileList.new_from_list(files)))
    label.add_controller(source)
    Gtk.ApplicationWindow(application=app, default_width=420, default_height=300, title='drag source', child=label).present()


app = Gtk.Application(application_id='org.superg.DragSource', flags=Gio.ApplicationFlags.NON_UNIQUE)
app.connect('activate', activate)
app.run([])
