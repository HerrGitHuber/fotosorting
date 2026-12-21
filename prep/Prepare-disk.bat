@echo off
rem ##########################################################################
rem #                                                                        #
rem #   ######  ######  ######  ######                                       #
rem #   #    #  #    #  #       #    #     MEINE BILDER - PREPARATION        #
rem #   ######  ######  ####    ######     copies her photos to the tablet   #
rem #   #       #   #   #       #          disk and makes the catalog        #
rem #   #       #    #  ######  #                                            #
rem #                                                                        #
rem ##########################################################################
rem
rem  QUICK SEARCH                               WHERE
rem  ------------------------------------------ -----------------------------
rem  set the source and the target disk         SETTINGS, right below
rem  identical copies once or twice             SETTINGS, COPY_DUPLICATES
rem  size of the large previews                 SETTINGS, LARGE_PREVIEWS
rem  what happened (log)                        TARGET\Fotosorting-Daten\prep
rem
rem  LEGEND:  lines in the SETTINGS block are the only ones to edit.
rem           The source is only read. Nothing is ever deleted.
rem           Interrupted? Just start this file again: it continues.
rem
rem ==========================================================================
rem =  SETTINGS                                                              =
rem ==========================================================================

rem  Folder with her photos (her original disk, or Marc's backup of it)
set "SOURCE=E:\"

rem  Her tablet disk (exFAT), its root
set "TARGET=F:\"

rem  Identical copies:          no = copy once (saves space)   yes = copy all
set "COPY_DUPLICATES=no"

rem  Large previews:            auto   2048   1600   1280   0 (none)
set "LARGE_PREVIEWS=auto"

rem  Parallel workers:          0 = automatic   1 ... 16
set "WORKERS=0"

rem ==========================================================================
rem =  END OF SETTINGS  (nothing to change below this line)                  =
rem ==========================================================================

title Meine Bilder - preparation
cd /d "%~dp0"
if not exist "%~dp0python\python.exe" (
  echo.
  echo  The Python of this tool is missing: %~dp0python\python.exe
  echo  Unpack the whole zip into this folder again.
  echo.
  pause
  exit /b 2
)
"%~dp0python\python.exe" "%~dp0fotosorting_prep.py" --source "%SOURCE%" --target "%TARGET%" --copy-duplicates %COPY_DUPLICATES% --large %LARGE_PREVIEWS% --workers %WORKERS%
echo.
echo  Finished. The window stays open so the result can be read.
pause
