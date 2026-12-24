"""Tornado handlers for frontend config storage."""

# Copyright (c) Jupyter Development Team.
# Distributed under the terms of the Modified BSD License.
import json
import logging
from asyncio import Future
from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from threading import Event

from jupyter_server.auth.decorator import authorized
from jupyter_server.base.handlers import APIHandler
from jupyter_server.extension.handler import ExtensionHandlerMixin
from tornado import gen, web
from tornado.concurrent import run_on_executor

from jupyterlab.commands import AppOptions, _ensure_options, build, build_check
from jupyterlab.coreconfig import CoreConfig

AUTH_RESOURCE = "jupyterlab:build"


class Builder:
    building = False
    executor = ThreadPoolExecutor(max_workers=5)
    canceled = False
    _canceling = False
    _kill_event: Event | None = None
    _future: Future[bool] | None = None

    def __init__(self, core_mode: bool, app_options: AppOptions | dict | None = None):
        app_options = _ensure_options(app_options)
        self.log = app_options.logger
        self.core_mode = core_mode
        self.app_dir = app_options.app_dir
        self.core_config = app_options.core_config
        self.labextensions_path = app_options.labextensions_path

    @gen.coroutine
    def get_status(self) -> Generator[object, list[str], dict[str, str]]:
        if self.core_mode:
            raise gen.Return({"status": "stable", "message": ""})
        if self.building:
            raise gen.Return({"status": "building", "message": ""})

        try:
            messages = yield self._run_build_check(
                self.app_dir, self.log, self.core_config, self.labextensions_path
            )
            status = "needed" if messages else "stable"
            if messages:
                self.log.warning("Build recommended")
                for message in messages:
                    self.log.warning(message)
            else:
                self.log.info("Build is up to date")
        except ValueError:
            self.log.warning("Could not determine jupyterlab build status without nodejs")
            status = "stable"
            messages = []

        raise gen.Return({"status": status, "message": "\n".join(messages)})

    @gen.coroutine
    def build(self) -> Generator[object, object, None]:
        if self._canceling:
            msg = "Cancel in progress"
            raise ValueError(msg)
        if not self.building:
            self.canceled = False
            future: Future[bool] = gen.Future()
            self._future = future
            self.building = True
            self._kill_event = evt = Event()
            try:
                yield self._run_build(
                    self.app_dir, self.log, evt, self.core_config, self.labextensions_path
                )
                future.set_result(True)
            except Exception as e:
                if str(e) == "Aborted":
                    future.set_result(False)
                else:
                    future.set_exception(e)
            finally:
                self.building = False
        try:
            current_future = self._future
            if current_future is None:
                msg = "No current build"
                raise ValueError(msg)
            yield current_future
        except Exception as e:
            raise e

    @gen.coroutine
    def cancel(self) -> Generator[object, object, None]:
        if not self.building:
            msg = "No current build"
            raise ValueError(msg)
        future = self._future
        kill_event = self._kill_event
        if future is None or kill_event is None:
            msg = "No current build"
            raise ValueError(msg)
        self._canceling = True
        try:
            kill_event.set()
            yield future
            self.canceled = True
        finally:
            self._canceling = False

    @run_on_executor
    def _run_build_check(
        self,
        app_dir: str,
        logger: logging.Logger,
        core_config: CoreConfig,
        labextensions_path: list[str],
    ) -> list[str]:
        return build_check(
            app_options=AppOptions(
                app_dir=app_dir,
                logger=logger,
                core_config=core_config,
                labextensions_path=labextensions_path,
            )
        )

    @run_on_executor
    def _run_build(
        self,
        app_dir: str,
        logger: logging.Logger,
        kill_event: Event,
        core_config: CoreConfig,
        labextensions_path: list[str],
    ) -> None:
        app_options = AppOptions(
            app_dir=app_dir,
            logger=logger,
            kill_event=kill_event,
            core_config=core_config,
            labextensions_path=labextensions_path,
        )
        try:
            build(app_options=app_options)
        except Exception:
            if kill_event.is_set():
                return
            self.log.warning("Build failed, running a clean and rebuild", exc_info=True)
            build(app_options=app_options, clean_staging=True)


class BuildHandler(ExtensionHandlerMixin, APIHandler):
    auth_resource = AUTH_RESOURCE

    def initialize(
        self,
        name: str = "",
        *args: object,
        builder: Builder | None = None,
        **kwargs: object,
    ) -> None:
        super().initialize(name, *args, **kwargs)
        if builder is None:
            msg = "Builder is required"
            raise ValueError(msg)
        self.builder = builder

    # `authorized` awaits coroutines but not Tornado futures, so these are
    # `async` rather than `gen.coroutine` methods.
    @web.authenticated
    @authorized
    async def get(self) -> None:
        data = await self.builder.get_status()
        self.finish(json.dumps(data))

    @web.authenticated
    @authorized
    async def delete(self) -> None:
        self.log.warning("Canceling build")
        try:
            await self.builder.cancel()
        except Exception as e:
            raise web.HTTPError(500, str(e)) from None
        self.set_status(204)

    @web.authenticated
    @authorized
    async def post(self) -> None:
        self.log.debug("Starting build")
        try:
            await self.builder.build()
        except Exception as e:
            raise web.HTTPError(500, str(e)) from None

        if self.builder.canceled:
            raise web.HTTPError(400, "Build canceled")

        self.log.debug("Build succeeded")
        self.set_status(200)


# The path for lab build.
build_path = r"/lab/api/build"
